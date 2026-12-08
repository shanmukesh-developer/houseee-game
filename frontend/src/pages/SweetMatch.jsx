import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Lock, RotateCcw, Star, Map as MapIcon, Check, Play, CircleHelp } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { playSound, shake } from '../utils/audio';
import { reportGame } from '../utils/rewards';
import { comboSound, burst, popText, nearMiss } from '../utils/rush';

const SPECIAL_NAMES = { h: 'Striped!', v: 'Striped!', wrap: 'Wrapped!', bomb: 'RAINBOW!', flutter: 'Flutter!' };
const SWEET_COLORS = ['#ff2d55', '#ff8c1a', '#ffd21f', '#1fcf5e', '#2f7bff', '#b04dff', '#fff'];

// ── Sweet Match v2: level map, goal levels, specials + combos (solo, offline) ──
const N = 8;
const PROGRESS_KEY = 'sv_sweet_progress';
const OLD_KEY = 'sv_sweet_level';
const CANDY = [
    { base: '#ff2d55', light: '#ffc2cf', dark: '#9e0026', name: 'ruby drops' },
    { base: '#ff8c1a', light: '#ffd9a8', dark: '#a84800', name: 'orange gems' },
    { base: '#ffd21f', light: '#fff6c2', dark: '#a87d00', name: 'lemon stars' },
    { base: '#1fcf5e', light: '#c2f9d6', dark: '#08732f', name: 'mint cubes' },
    { base: '#2f7bff', light: '#c4dbff', dark: '#0b3aa3', name: 'blueberries' },
    { base: '#b04dff', light: '#ecd2ff', dark: '#5e12a3', name: 'grape hearts' },
];
const COLOR_SETS = { 4: [0, 2, 3, 4], 5: [0, 1, 2, 3, 4], 6: [0, 1, 2, 3, 4, 5] };
const CANDY_PTS = 30;

let uid = Date.now() % 1e9; // unique even across hot reloads
const piece = (t, sp = null, fromR = -1) => ({ id: uid++, t, sp, fromR });
const rnd = (n) => Math.floor(Math.random() * n);
const key = (r, c) => `${r},${c}`;
const unkey = (k) => k.split(',').map(Number);
const inB = (r, c) => r >= 0 && c >= 0 && r < N && c < N;
const wait = (ms) => new Promise(res => setTimeout(res, ms));

// ── levels ─────────────────────────────────────────────────────
function frostPattern(lv) {
    const f = Array.from({ length: N }, () => Array(N).fill(0));
    const kind = Math.floor((lv - 2) / 3) % 5;
    const thick = lv >= 11 ? 2 : 1;
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
        let on = false;
        if (kind === 0) on = r >= 2 && r <= 5 && c >= 2 && c <= 5;
        if (kind === 1) on = r >= 5;
        if (kind === 2) on = r === c || r + c === N - 1;
        if (kind === 3) on = r === 0 || c === 0 || r === N - 1 || c === N - 1;
        if (kind === 4) on = r >= 3 && (r + c) % 2 === 0;
        if (on) f[r][c] = (kind === 0 && r >= 3 && r <= 4 && c >= 3 && c <= 4) || (kind === 2 && r >= 3 && r <= 4) ? thick : 1;
    }
    return f;
}

// Stress-free, endless levels: goals rise slowly and then plateau, moves stay generous,
// and every loss on a level adds +3 moves next try (up to +9) so nobody gets stuck.
const FAIL_KEY = 'sv_sweet_fails';
const readFails = () => { try { return JSON.parse(localStorage.getItem(FAIL_KEY) || '{}'); } catch { return {}; } };
const writeFails = (f) => { try { localStorage.setItem(FAIL_KEY, JSON.stringify(f)); } catch { /* ignore */ } };
function levelSpec(lv) {
    const colors = lv <= 4 ? 4 : lv <= 12 ? 5 : 6;
    const set = COLOR_SETS[colors];
    const kind = ['collect', 'frost', 'score'][(lv - 1) % 3];
    const step = Math.min(lv, 30); // difficulty stops growing after level 30
    const s1 = 2500 + step * 150;
    const spec = { lv, colors, set, kind, stars: [s1, Math.round(s1 * 2.2), Math.round(s1 * 3.4)] };
    if (kind === 'collect') {
        spec.t = set[(lv * 3) % set.length];
        spec.count = Math.min(32, 15 + Math.floor(step * 0.6));
        spec.moves = Math.max(22, 26 - Math.floor(step / 8));
    } else if (kind === 'frost') {
        spec.frost = frostPattern(lv);
        spec.moves = Math.max(22, 28 - Math.floor(step / 6));
    } else {
        const target = 3500 + step * 170;
        spec.stars = [target, Math.round(target * 1.5), Math.round(target * 2.1)];
        spec.moves = Math.max(20, 24 - Math.floor(step / 8));
    }
    const fails = readFails()[lv] || 0;
    spec.bonus = Math.min(9, fails * 3);
    spec.moves += spec.bonus;
    return spec;
}
const goalText = (s) => s.kind === 'collect' ? `Collect ${s.count} ${CANDY[s.t].name}` : s.kind === 'frost' ? 'Clear all the frosting' : `Score ${s.stars[0].toLocaleString('en-IN')} points`;

function loadProgress() {
    try {
        const p = JSON.parse(localStorage.getItem(PROGRESS_KEY) || 'null');
        if (p && p.unlocked) return p;
        const old = +localStorage.getItem(OLD_KEY) || 1;
        return { unlocked: Math.max(1, old), stars: {} };
    } catch { return { unlocked: 1, stars: {} }; }
}
const saveProgress = (p) => { try { localStorage.setItem(PROGRESS_KEY, JSON.stringify(p)); } catch { /* ignore */ } };

// ── board logic ────────────────────────────────────────────────
function makeGrid(set) {
    const g = [];
    for (let r = 0; r < N; r++) {
        g.push([]);
        for (let c = 0; c < N; c++) {
            let t;
            do { t = set[rnd(set.length)]; } while (
                (c >= 2 && g[r][c - 1].t === t && g[r][c - 2].t === t) ||
                (r >= 2 && g[r - 1][c].t === t && g[r - 2][c].t === t)
            );
            g[r].push(piece(t, null, r - N));
        }
    }
    return findHint(g) ? g : makeGrid(set);
}

function findRuns(g) {
    const runs = [];
    for (let r = 0; r < N; r++) {
        let s = 0;
        for (let c = 1; c <= N; c++) {
            if (c < N && g[r][c].t >= 0 && g[r][c].t === g[r][s].t) continue;
            if (c - s >= 3 && g[r][s].t >= 0) runs.push({ cells: Array.from({ length: c - s }, (_, i) => [r, s + i]), dir: 'h' });
            s = c;
        }
    }
    for (let c = 0; c < N; c++) {
        let s = 0;
        for (let r = 1; r <= N; r++) {
            if (r < N && g[r][c].t >= 0 && g[r][c].t === g[s][c].t) continue;
            if (r - s >= 3 && g[s][c].t >= 0) runs.push({ cells: Array.from({ length: r - s }, (_, i) => [s + i, c]), dir: 'v' });
            s = r;
        }
    }
    return runs;
}

function findSquares(g, taken) {
    const out = [];
    for (let r = 0; r < N - 1; r++) for (let c = 0; c < N - 1; c++) {
        const t = g[r][c].t;
        if (t < 0) continue;
        const cells = [[r, c], [r, c + 1], [r + 1, c], [r + 1, c + 1]];
        if (cells.every(([rr, cc]) => g[rr][cc].t === t && !taken.has(key(rr, cc)))) {
            out.push(cells);
            cells.forEach(([rr, cc]) => taken.add(key(rr, cc)));
        }
    }
    return out;
}

const isSpecial = (p) => !!p?.sp;
function swapValid(g, a, b) {
    const pa = g[a[0]][a[1]], pb = g[b[0]][b[1]];
    if (pa.sp === 'bomb' || pb.sp === 'bomb' || (isSpecial(pa) && isSpecial(pb))) return true;
    const t = g.map(row => row.slice());
    [t[a[0]][a[1]], t[b[0]][b[1]]] = [pb, pa];
    return findRuns(t).length > 0 || findSquares(t, new Set()).length > 0;
}
function findHint(g) {
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
        for (const [dr, dc] of [[0, 1], [1, 0]]) {
            const r2 = r + dr, c2 = c + dc;
            if (r2 < N && c2 < N && swapValid(g, [r, c], [r2, c2])) return [[r, c], [r2, c2]];
        }
    }
    return null;
}

// which cells clear and which specials get made
function planMatches(g, swapAt) {
    const runs = findRuns(g);
    const toClear = new Set();
    const specials = [];
    const at = new Set();
    runs.forEach(run => run.cells.forEach(([r, c]) => toClear.add(key(r, c))));
    const pick = (cells) => (swapAt && cells.find(([r, c]) => swapAt.some(([sr, sc]) => sr === r && sc === c))) || cells[Math.floor(cells.length / 2)];
    const make = (cell, t, sp) => {
        if (at.has(key(...cell))) return;
        at.add(key(...cell));
        specials.push({ at: cell, t, sp });
    };
    runs.forEach(run => { if (run.cells.length >= 5) { make(pick(run.cells), -1, 'bomb'); run.used = true; } });
    const hs = runs.filter(r => r.dir === 'h'), vs = runs.filter(r => r.dir === 'v');
    hs.forEach(h => vs.forEach(v => {
        if (h.used || v.used) return;
        const shared = h.cells.find(([r, c]) => v.cells.some(([r2, c2]) => r === r2 && c === c2));
        if (!shared) return;
        make(shared, g[shared[0]][shared[1]].t, 'wrap');
        h.used = true; v.used = true;
    }));
    runs.forEach(run => {
        if (run.used || run.cells.length !== 4) return;
        const cell = pick(run.cells);
        make(cell, g[cell[0]][cell[1]].t, run.dir === 'h' ? 'v' : 'h');
    });
    findSquares(g, new Set(toClear)).forEach(cells => {
        cells.forEach(([r, c]) => toClear.add(key(r, c)));
        const cell = pick(cells);
        make(cell, g[cell[0]][cell[1]].t, 'flutter');
    });
    return { toClear, specials };
}

// ── art ────────────────────────────────────────────────────────
const SHAPES = [
    'M20 4 C30 14 34 20 34 25 A14 14 0 0 1 6 25 C6 20 10 14 20 4 Z',
    'M20 3 L35 14 L30.5 35 L9.5 35 L5 14 Z',
    'M20 3 L25 13.5 L36.5 15 L28 23 L30.5 35.5 L20 29.5 L9.5 35.5 L12 23 L3.5 15 L15 13.5 Z',
    'M12 5 H28 A7 7 0 0 1 35 12 V28 A7 7 0 0 1 28 35 H12 A7 7 0 0 1 5 28 V12 A7 7 0 0 1 12 5 Z',
    'M20 4.5 A15.5 15.5 0 1 1 19.99 4.5 Z',
    'M20 35 C6 25 3 18 3 13 A8.5 8.5 0 0 1 20 9 A8.5 8.5 0 0 1 37 13 C37 18 34 25 20 35 Z',
];
function CandyDefs() {
    return (
        <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden>
            <defs>
                {CANDY.map((cd, t) => (
                    <React.Fragment key={t}>
                        <radialGradient id={`smg${t}`} cx="36%" cy="30%" r="78%">
                            <stop offset="0" stopColor={cd.light} />
                            <stop offset="0.42" stopColor={cd.base} />
                            <stop offset="1" stopColor={cd.dark} />
                        </radialGradient>
                        <clipPath id={`smc${t}`}><path d={SHAPES[t]} /></clipPath>
                    </React.Fragment>
                ))}
                <radialGradient id="smorb" cx="50%" cy="50%" r="50%">
                    <stop offset="0" stopColor="#fff" stopOpacity="0.95" />
                    <stop offset="0.35" stopColor="#fff" stopOpacity="0.35" />
                    <stop offset="1" stopColor="#fff" stopOpacity="0" />
                </radialGradient>
            </defs>
        </svg>
    );
}

function wedge(i) {
    const a0 = (i * 60 - 90) * Math.PI / 180, a1 = ((i + 1) * 60 - 90) * Math.PI / 180;
    return `M20 20 L${20 + 16 * Math.cos(a0)} ${20 + 16 * Math.sin(a0)} A16 16 0 0 1 ${20 + 16 * Math.cos(a1)} ${20 + 16 * Math.sin(a1)} Z`;
}

const Candy = React.memo(function Candy({ t, sp, size }) {
    if (sp === 'bomb') {
        return (
            <svg viewBox="0 0 40 40" width={size} height={size} style={{ overflow: 'visible' }}>
                <circle cx="20" cy="21.5" r="16" fill="#000" opacity="0.25" />
                <g className="sm-spin" style={{ transformOrigin: '20px 20px' }}>
                    {CANDY.map((cd, i) => <path key={i} d={wedge(i)} fill={cd.base} />)}
                </g>
                <circle cx="20" cy="20" r="16" fill="url(#smorb)" />
                <circle cx="20" cy="20" r="15.4" fill="none" stroke="#fff" strokeWidth="1.4" opacity="0.85" />
                <circle cx="20" cy="20" r="5" fill="#fff" />
                <ellipse cx="13" cy="11" rx="5.5" ry="2.6" fill="#fff" opacity="0.85" transform="rotate(-32 13 11)" />
            </svg>
        );
    }
    const cd = CANDY[t] || CANDY[0];
    const body = (
        <>
            <path d={SHAPES[t]} transform="translate(0 1.6)" fill="#000" opacity="0.28" />
            <path d={SHAPES[t]} fill={`url(#smg${t})`} stroke={cd.dark} strokeWidth="1.2" strokeLinejoin="round" />
            {(sp === 'h' || sp === 'v') && (
                <g clipPath={`url(#smc${t})`}>
                    <g transform={sp === 'v' ? 'rotate(90 20 20)' : undefined} fill="#fff" opacity="0.9">
                        <rect x="0" y="12" width="40" height="3.2" /><rect x="0" y="18.4" width="40" height="3.2" /><rect x="0" y="24.8" width="40" height="3.2" />
                    </g>
                </g>
            )}
            <ellipse cx="14" cy="12.5" rx="6" ry="3" fill="#fff" opacity="0.8" transform="rotate(-30 14 12.5)" />
            <circle cx="24" cy="9.5" r="1.4" fill="#fff" opacity="0.75" />
        </>
    );
    return (
        <svg viewBox="0 0 40 40" width={size} height={size} style={{ overflow: 'visible' }}>
            {sp === 'wrap' && (
                <g fill={cd.light} stroke={cd.dark} strokeWidth="1.1" strokeLinejoin="round">
                    <path d="M1 11 L11 20 L1 29 L4 20 Z" /><path d="M39 11 L29 20 L39 29 L36 20 Z" />
                </g>
            )}
            {sp === 'flutter' && (
                <g fill="#eaf6ff" stroke="#7fb7e6" strokeWidth="0.9" opacity="0.95">
                    <ellipse cx="7" cy="11" rx="7" ry="4.2" transform="rotate(-28 7 11)" />
                    <ellipse cx="33" cy="11" rx="7" ry="4.2" transform="rotate(28 33 11)" />
                </g>
            )}
            {sp === 'flutter' ? <g transform="translate(4 5) scale(0.8)">{body}</g> : body}
            {sp === 'wrap' && <path d={SHAPES[t]} fill="none" stroke="#fff" strokeWidth="1.6" opacity="0.55" strokeDasharray="3 3" />}
        </svg>
    );
});

function Frost({ layers, size }) {
    if (!layers) return null;
    const thick = layers >= 2;
    return (
        <div className="absolute rounded-[10px] overflow-hidden" style={{
            inset: 1.5,
            background: thick ? 'linear-gradient(160deg,#ffe3f1 0%,#ff9fd0 55%,#f06aae 100%)' : 'linear-gradient(160deg,#fff7fb 0%,#ffd6ea 60%,#ffb8da 100%)',
            boxShadow: thick ? 'inset 0 0 0 2px rgba(255,255,255,0.9), inset 0 -3px 0 rgba(160,20,90,0.35)' : 'inset 0 0 0 1px rgba(255,255,255,0.8), inset 0 -2px 0 rgba(200,60,130,0.25)',
        }}>
            <svg viewBox="0 0 40 40" width={size} height={size} className="absolute inset-0 opacity-50">
                <path d="M6 12 Q14 6 22 12 T38 12 M2 24 Q10 18 18 24 T34 24 M6 36 Q14 30 22 36 T38 36" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" />
            </svg>
        </div>
    );
}

// ── level map ──────────────────────────────────────────────────
function LevelMap({ progress, onPick, onBack }) {
    const scroller = useRef(null);
    const total = Math.max(progress.unlocked + 9, 24);
    const GAP = 104;
    const H = total * GAP + 160;
    const W = 360;
    const pos = (lv) => ({ x: W / 2 + Math.sin(lv * 0.85) * 104, y: H - 110 - (lv - 1) * GAP });
    const totalStars = Object.values(progress.stars).reduce((a, b) => a + b, 0);
    useLayoutEffect(() => {
        const el = scroller.current;
        if (el) el.scrollTop = pos(progress.unlocked).y - el.clientHeight * 0.6;
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    let d = '';
    for (let lv = 1; lv <= total; lv++) {
        const p = pos(lv);
        if (lv === 1) d = `M${p.x} ${p.y}`;
        else { const q = pos(lv - 1); d += ` C${q.x} ${q.y - GAP / 2} ${p.x} ${p.y + GAP / 2} ${p.x} ${p.y}`; }
    }
    return (
        <div className="fixed inset-0 flex flex-col text-white select-none bg-[linear-gradient(180deg,#1b0630_0%,#4a0f4f_40%,#9c2a6e_80%,#ff7eb3_100%)]">
            <header className="relative z-10 flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2 bg-gradient-to-b from-black/40 to-transparent">
                <button onClick={onBack} className="p-2.5 rounded-xl bg-black/25 border border-white/20" aria-label="Back"><ArrowLeft size={20} /></button>
                <div className="flex-1">
                    <div className="font-display text-xl font-black tracking-wide">Sweet Match</div>
                    <div className="text-[11px] text-pink-100/80 font-semibold">Level {progress.unlocked} unlocked</div>
                </div>
                <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-2xl bg-black/30 border border-white/15">
                    <Star size={16} className="fill-yellow-300 text-yellow-300" /><span className="font-black">{totalStars}</span>
                </div>
            </header>
            <div ref={scroller} className="flex-1 overflow-y-auto no-scrollbar -mt-14">
                <div className="relative mx-auto" style={{ width: W, height: H }}>
                    {/* soft sugar clouds */}
                    {Array.from({ length: Math.ceil(total / 2) }, (_, i) => (
                        <div key={i} className="absolute rounded-full blur-2xl opacity-25" style={{
                            left: (i * 137) % 300 - 40, top: H - 200 - i * GAP * 2, width: 160, height: 120,
                            background: ['#ff7eb3', '#a855f7', '#ffd21f', '#2f7bff'][i % 4],
                        }} />
                    ))}
                    {Array.from({ length: Math.ceil(total / 3) }, (_, i) => (
                        <div key={`c${i}`} className="absolute opacity-30" style={{ left: i % 2 ? 8 : W - 52, top: H - 170 - i * GAP * 3, transform: `rotate(${i * 37}deg)` }}>
                            <Candy t={i % 6} sp={null} size={40} />
                        </div>
                    ))}
                    <svg width={W} height={H} className="absolute inset-0">
                        <path d={d} fill="none" stroke="rgba(0,0,0,0.25)" strokeWidth="26" strokeLinecap="round" transform="translate(0 4)" />
                        <path d={d} fill="none" stroke="#ffe9f3" strokeWidth="22" strokeLinecap="round" />
                        <path d={d} fill="none" stroke="#ff8cc0" strokeWidth="22" strokeLinecap="round" strokeDasharray="10 14" opacity="0.6" />
                    </svg>
                    {Array.from({ length: total }, (_, i) => {
                        const lv = i + 1;
                        const p = pos(lv);
                        const locked = lv > progress.unlocked;
                        const current = lv === progress.unlocked;
                        const st = progress.stars[lv] || 0;
                        const sz = current ? 66 : 54;
                        return (
                            <button key={lv} disabled={locked} onClick={() => onPick(lv)}
                                className="absolute grid place-items-center" style={{ left: p.x - sz / 2, top: p.y - sz / 2, width: sz, height: sz }}>
                                {current && <span className="absolute -inset-2 rounded-full sm-pulse" style={{ background: 'radial-gradient(circle, rgba(255,230,120,0.65), transparent 70%)' }} />}
                                <span className="absolute inset-0 rounded-full" style={{
                                    background: locked ? 'linear-gradient(180deg,#8a7d96,#4b4257)' : current ? 'linear-gradient(180deg,#fff3a8,#ffb020 55%,#e07800)' : 'linear-gradient(180deg,#ff9cc8,#ff3d8b 55%,#c2185b)',
                                    boxShadow: '0 5px 0 rgba(0,0,0,0.3), inset 0 3px 0 rgba(255,255,255,0.55), inset 0 -4px 0 rgba(0,0,0,0.18)',
                                    border: '3px solid #fff',
                                }} />
                                <span className={`relative font-display font-black ${current ? 'text-2xl text-[#7a3a00]' : 'text-lg'}`} style={{ textShadow: current ? 'none' : '0 2px 0 rgba(0,0,0,0.25)' }}>
                                    {locked ? <Lock size={18} /> : lv}
                                </span>
                                {!locked && st > 0 && (
                                    <span className="absolute -bottom-4 flex gap-[1px]">
                                        {[1, 2, 3].map(s => <Star key={s} size={13} className={s <= st ? 'fill-yellow-300 text-yellow-500' : 'fill-black/30 text-white/40'} />)}
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </div>
            </div>
        </div>
    );
}

// ── game ───────────────────────────────────────────────────────
function useSynced(init) {
    const [v, setV] = useState(init);
    const ref = useRef(v);
    const set = useCallback((x) => { ref.current = typeof x === 'function' ? x(ref.current) : x; setV(ref.current); }, []);
    return [v, set, ref];
}

const CHEERS = [null, null, 'Nice!', 'Yummy!', 'Super sweet!', 'Candy storm!'];

export default function SweetMatch() {
    const navigate = useNavigate();
    const [progress, setProgress] = useState(loadProgress);
    const [screen, setScreen] = useState('map'); // map | intro | play
    const [spec, setSpec] = useState(() => levelSpec(loadProgress().unlocked));
    const [grid, setGrid, gridRef] = useSynced(() => makeGrid(spec.set));
    const [frost, setFrost, frostRef] = useSynced(() => Array.from({ length: N }, () => Array(N).fill(0)));
    const [moves, setMoves, movesRef] = useSynced(spec.moves);
    const [score, setScore, scoreRef] = useSynced(0);
    const [collected, setCollected, collectedRef] = useSynced(0);
    const [busy, setBusy] = useState(false);
    const [clearing, setClearing] = useState(new Set());
    const [hint, setHint] = useState(null);
    const [selected, setSelected] = useState(null);
    const [banner, setBanner] = useState(null);
    const [result, setResult] = useState(null);
    const [size, setSize] = useState(40);
    const [shakeIds, setShakeIds] = useState([]);
    const [fx, setFx] = useState([]);
    const [flyers, setFlyers] = useState([]);
    const specRef = useRef(spec);
    specRef.current = spec;
    const boardRef = useRef(null);
    const goalRef = useRef(null);
    const drag = useRef(null);
    const idle = useRef(null);
    const fxId = useRef(1);
    const [howOpen, setHowOpen] = useState(() => { try { return !localStorage.getItem('sv_seen_sweetmatch'); } catch { return false; } });
    const closeHow = () => { setHowOpen(false); try { localStorage.setItem('sv_seen_sweetmatch', '1'); } catch { /* ignore */ } };

    // how much of the goal is still left, read from refs (always current)
    const leftNow = () => {
        const s = specRef.current;
        if (s.kind === 'collect') return Math.max(0, s.count - collectedRef.current);
        if (s.kind === 'frost') return frostRef.current.reduce((a, row) => a + row.reduce((x, y) => x + y, 0), 0);
        return Math.max(0, s.stars[0] - scoreRef.current);
    };
    const boardTop = () => {
        const b = boardRef.current?.getBoundingClientRect();
        return b ? b.top + 36 : window.innerHeight * 0.3;
    };
    const centerOf = (el) => {
        const r = el?.getBoundingClientRect();
        return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : { x: window.innerWidth / 2, y: 80 };
    };

    useEffect(() => {
        const fit = () => setSize(Math.floor(Math.min((window.innerWidth - 28) / N, (window.innerHeight - 300) / N, 56)));
        fit();
        window.addEventListener('resize', fit);
        return () => window.removeEventListener('resize', fit);
    }, []);

    const frostLeft = (f = frostRef.current) => f.reduce((a, row) => a + row.reduce((x, y) => x + y, 0), 0);
    const goalDone = () => {
        const s = specRef.current;
        if (s.kind === 'collect') return collectedRef.current >= s.count;
        if (s.kind === 'frost') return frostLeft() === 0;
        return scoreRef.current >= s.stars[0];
    };
    const starsFor = (sc) => specRef.current.stars.filter(x => sc >= x).length;

    const openLevel = (lv) => { setSpec(levelSpec(lv)); setScreen('intro'); };
    const startLevel = useCallback((s) => {
        setSpec(s);
        specRef.current = s;
        setGrid(makeGrid(s.set));
        setFrost(s.frost ? s.frost.map(r => r.slice()) : Array.from({ length: N }, () => Array(N).fill(0)));
        setMoves(s.moves);
        setScore(0);
        setCollected(0);
        setResult(null);
        setHint(null);
        setSelected(null);
        setFx([]);
        setFlyers([]);
        setScreen('play');
    }, [setGrid, setFrost, setMoves, setScore, setCollected]);

    // idle hint
    useEffect(() => {
        clearTimeout(idle.current);
        setHint(null);
        if (busy || result || screen !== 'play') return;
        idle.current = setTimeout(() => setHint(findHint(gridRef.current)), 5000);
        return () => clearTimeout(idle.current);
    }, [grid, busy, result, screen, gridRef]);

    const say = (text) => { setBanner({ text, id: Date.now() }); setTimeout(() => setBanner(null), 1000); };
    const addFx = (items, ttl = 700) => {
        const withIds = items.map(it => ({ ...it, id: fxId.current++ }));
        setFx(f => [...f, ...withIds]);
        setTimeout(() => setFx(f => f.filter(x => !withIds.includes(x))), ttl);
    };

    // pick where a flutter flies: frosting first, then the goal candy, else anything
    const flutterTarget = (g, toClear) => {
        const s = specRef.current;
        const free = [];
        for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (!toClear.has(key(r, c))) free.push([r, c]);
        const pref = free.filter(([r, c]) => (s.kind === 'frost' && frostRef.current[r][c] > 0) || (s.kind === 'collect' && g[r][c].t === s.t));
        const pool = pref.length ? pref : free;
        return pool.length ? pool[rnd(pool.length)] : null;
    };

    // grow the clear set through every special it touches
    const expand = (g, toClear, used, effects) => {
        const queue = [...toClear];
        const add = (r, c) => { if (!inB(r, c)) return; const k = key(r, c); if (!toClear.has(k)) { toClear.add(k); queue.push(k); } };
        while (queue.length) {
            const [r, c] = unkey(queue.pop());
            const p = g[r][c];
            if (!p || used.has(p.id)) continue;
            used.add(p.id);
            if (p.sp === 'h') { effects.push({ kind: 'beam', dir: 'h', i: r, t: p.t }); for (let cc = 0; cc < N; cc++) add(r, cc); }
            if (p.sp === 'v') { effects.push({ kind: 'beam', dir: 'v', i: c, t: p.t }); for (let rr = 0; rr < N; rr++) add(rr, c); }
            if (p.sp === 'wrap') { effects.push({ kind: 'blast', r, c, rad: 1, t: p.t }); for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) add(r + dr, c + dc); }
            if (p.sp === 'flutter') {
                const tgt = flutterTarget(g, toClear);
                if (tgt) { effects.push({ kind: 'dart', from: [r, c], to: tgt, t: p.t }); add(...tgt); }
            }
            if (p.sp === 'bomb') {
                const counts = {};
                g.forEach(row => row.forEach(q => { if (q.t >= 0) counts[q.t] = (counts[q.t] || 0) + 1; }));
                const col = +Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
                effects.push({ kind: 'blast', r, c, rad: 2, rainbow: true });
                for (let rr = 0; rr < N; rr++) for (let cc = 0; cc < N; cc++) if (g[rr][cc].t === col) add(rr, cc);
            }
        }
    };

    const cellCenter = (r, c) => {
        const b = boardRef.current?.getBoundingClientRect();
        return b ? { x: b.left + c * size + size / 2, y: b.top + r * size + size / 2 } : { x: 0, y: 0 };
    };

    // ── cascade resolver ───────────────────────────────────────
    const resolve = async (g, swapAt, forced) => {
        let cascade = 0;
        while (true) {
            let toClear, specials = [];
            const used = new Set(forced?.used || []);
            const effects = [...(forced?.effects || [])];
            if (forced) toClear = new Set(forced.cells);
            else ({ toClear, specials } = planMatches(g, swapAt));
            forced = null;
            if (!toClear.size) break;
            expand(g, toClear, used, effects);
            specials.forEach(s => toClear.delete(key(...s.at)));
            cascade += 1;

            // score, goal, frosting
            const s = specRef.current;
            const pts = toClear.size * CANDY_PTS * cascade + specials.length * 120 + effects.length * 60;
            const scoreBefore = scoreRef.current;
            const leftBefore = leftNow();
            setScore(x => x + pts);
            let got = 0;
            const f = frostRef.current.map(row => row.slice());
            let frostHit = false;
            const shards = [];
            const goalFly = [];
            toClear.forEach(k => {
                const [r, c] = unkey(k);
                const p = g[r][c];
                if (f[r][c] > 0) { f[r][c] -= 1; frostHit = true; shards.push({ kind: 'shard', r, c, color: '#ffd6ea', n: 4 }); }
                if (p && p.t >= 0) shards.push({ kind: 'shard', r, c, color: CANDY[p.t].base, n: toClear.size > 18 ? 2 : 4 });
                if (s.kind === 'collect' && p && p.t === s.t) { got += 1; if (goalFly.length < 10) goalFly.push([r, c]); }
            });
            if (frostHit) setFrost(f);
            if (got) {
                setCollected(x => x + got);
                const gr = goalRef.current?.getBoundingClientRect();
                if (gr) {
                    const tx = gr.left + gr.width / 2, ty = gr.top + gr.height / 2;
                    const fl = goalFly.map(([r, c], i) => ({ id: fxId.current++, t: s.t, ...cellCenter(r, c), tx, ty, delay: i * 0.03 }));
                    setFlyers(x => [...x, ...fl]);
                    setTimeout(() => setFlyers(x => x.filter(y => !fl.includes(y))), 900);
                }
            }
            // score popup at the middle of what cleared
            const cellsArr = [...toClear].map(unkey);
            const mr = cellsArr.reduce((a, [r]) => a + r, 0) / cellsArr.length, mc = cellsArr.reduce((a, [, c]) => a + c, 0) / cellsArr.length;
            addFx([...effects, ...shards, { kind: 'pts', r: mr, c: mc, text: `+${pts}` }], 900);

            if (effects.some(e => e.kind === 'blast' && e.rainbow)) playSound('explode', { shakeScreen: false });
            else if (effects.some(e => e.kind === 'blast')) playSound('hit', { shakeScreen: true });
            else if (effects.some(e => e.kind === 'beam')) playSound('shoot', { haptic: true, shakeScreen: false });
            // rush: every link in a chain climbs in pitch and bursts bigger
            comboSound(cascade + (toClear.size >= 9 ? 1 : 0), { base: 587.33 });
            if (cascade >= 3 || toClear.size >= 12) playSound('combo', { shakeScreen: false, haptic: true });
            const mid = cellCenter(mr, mc);
            burst(mid.x, mid.y, { count: Math.min(40, 8 + toClear.size + cascade * 4), spread: 60 + cascade * 18 + Math.min(80, toClear.size * 3), colors: SWEET_COLORS });
            if (cascade >= 2) popText(`Chain ×${cascade}`, { y: boardTop(), size: Math.min(50, 24 + cascade * 5), tone: cascade >= 4 ? 'gold' : 'pink', duration: 0.9 });
            if (cascade >= 4) shake('soft');
            if (CHEERS[Math.min(cascade + (toClear.size >= 12 ? 1 : 0), 5)]) say(CHEERS[Math.min(cascade + (toClear.size >= 12 ? 1 : 0), 5)]);
            // a special was made: give it its own little moment
            if (specials.length) {
                const sp0 = specials[0];
                const at = cellCenter(sp0.at[0], sp0.at[1]);
                burst(at.x, at.y, { count: 14, spread: 50, colors: [CANDY[sp0.t]?.base || '#fff', '#fff', '#fde047'], shape: 'dot' });
                popText(SPECIAL_NAMES[sp0.sp] || 'Special!', { x: Math.min(window.innerWidth - 70, Math.max(70, at.x)), y: at.y - 26, size: sp0.sp === 'bomb' ? 30 : 22, tone: sp0.sp === 'bomb' ? 'gold' : 'cyan', duration: 0.8 });
            }
            // stars earned mid-level
            s.stars.forEach((sv, i) => {
                if (scoreBefore < sv && scoreRef.current >= sv) {
                    const st = centerOf(document.getElementById(`sm-star-${i}`));
                    setTimeout(() => {
                        burst(st.x, st.y, { count: 18 + i * 6, spread: 70, colors: ['#fde047', '#fbbf24', '#fff'] });
                        comboSound(7 + i * 2, { base: 659.25 });
                        popText(`${'★'.repeat(i + 1)}`, { x: st.x < 70 ? 70 : st.x > window.innerWidth - 70 ? window.innerWidth - 70 : st.x, y: st.y + 44, size: 30, tone: 'gold', duration: 0.9 });
                    }, 250);
                }
            });
            // goal build-up and payoff
            const leftAfter = leftNow();
            if (leftBefore > 0 && leftAfter === 0) {
                setTimeout(() => {
                    const gc = centerOf(goalRef.current);
                    burst(gc.x, gc.y, { count: 30, spread: 110, colors: ['#4ade80', '#fde047', '#fff', '#f472b6'] });
                    comboSound(9, { base: 659.25 });
                    popText('GOAL DONE!', { y: boardTop() + 60, size: 44, tone: 'green', duration: 1.2 });
                }, 300);
            } else if (leftBefore > 3 && leftAfter > 0 && leftAfter <= 3 && s.kind !== 'score') {
                popText(`${leftAfter} MORE!`, { y: boardTop() + 50, size: 34, tone: 'cyan', duration: 0.9 });
            }

            setClearing(new Set([...toClear].map(k => { const [r, c] = unkey(k); return g[r][c]?.id; })));
            await wait(220);
            setClearing(new Set());

            const ng = g.map(row => row.slice());
            toClear.forEach(k => { const [r, c] = unkey(k); ng[r][c] = null; });
            specials.forEach(sp => { ng[sp.at[0]][sp.at[1]] = piece(sp.t, sp.sp, sp.at[0]); });
            // gravity + refill (new candies drop in from above their column)
            for (let c = 0; c < N; c++) {
                const col = [];
                for (let r = N - 1; r >= 0; r--) if (ng[r][c]) col.push(ng[r][c]);
                const missing = N - col.length;
                for (let r = N - 1, i = 0; r >= 0; r--, i++) {
                    ng[r][c] = col[i] || piece(s.set[rnd(s.set.length)], null, r - missing);
                }
            }
            g = ng;
            setGrid(g);
            swapAt = null;
            await wait(250);
        }
        if (!findHint(g)) {
            say('Shuffle!');
            await wait(450);
            g = makeGrid(specRef.current.set);
            setGrid(g);
        }
        return g;
    };

    // two specials (or a rainbow) swapped together
    const comboFor = (g, a, b) => {
        const pa = g[b[0]][b[1]], pb = g[a[0]][a[1]]; // positions after the swap
        const cells = new Set([key(...a), key(...b)]);
        const used = new Set();
        const effects = [];
        const [r0, c0] = b;
        const sps = [pa.sp, pb.sp];
        const striped = (sp) => sp === 'h' || sp === 'v';
        if (pa.sp === 'bomb' && pb.sp === 'bomb') {
            for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) cells.add(key(r, c));
            used.add(pa.id); used.add(pb.id);
            effects.push({ kind: 'blast', r: r0, c: c0, rad: 5, rainbow: true });
            return { cells, used, effects, cheer: 'Sugar quake!' };
        }
        if (sps.includes('bomb')) {
            const bomb = pa.sp === 'bomb' ? pa : pb;
            const other = bomb === pa ? pb : pa;
            used.add(bomb.id);
            effects.push({ kind: 'blast', r: r0, c: c0, rad: 2, rainbow: true });
            for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
                const q = g[r][c];
                if (q.t !== other.t || q.sp === 'bomb') continue;
                if (other.sp && other.sp !== 'bomb') {
                    const sp = striped(other.sp) ? (Math.random() < 0.5 ? 'h' : 'v') : other.sp;
                    g[r][c] = { ...q, sp };
                }
                cells.add(key(r, c));
            }
            return { cells, used, effects, cheer: other.sp ? 'Rainbow storm!' : 'Rainbow blast!' };
        }
        if (striped(pa.sp) && striped(pb.sp)) {
            used.add(pa.id); used.add(pb.id);
            for (let i = 0; i < N; i++) { cells.add(key(r0, i)); cells.add(key(i, c0)); }
            effects.push({ kind: 'beam', dir: 'h', i: r0, t: pa.t }, { kind: 'beam', dir: 'v', i: c0, t: pb.t });
            return { cells, used, effects, cheer: 'Cross fire!' };
        }
        if ((striped(pa.sp) && pb.sp === 'wrap') || (pa.sp === 'wrap' && striped(pb.sp))) {
            used.add(pa.id); used.add(pb.id);
            for (let d = -1; d <= 1; d++) {
                for (let i = 0; i < N; i++) {
                    if (inB(r0 + d, i)) cells.add(key(r0 + d, i));
                    if (inB(i, c0 + d)) cells.add(key(i, c0 + d));
                }
                effects.push({ kind: 'beam', dir: 'h', i: r0 + d, t: pa.t }, { kind: 'beam', dir: 'v', i: c0 + d, t: pb.t });
            }
            return { cells, used, effects: effects.filter(e => e.i >= 0 && e.i < N), cheer: 'Mega cross!' };
        }
        if (pa.sp === 'wrap' && pb.sp === 'wrap') {
            used.add(pa.id); used.add(pb.id);
            for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) if (inB(r0 + dr, c0 + dc)) cells.add(key(r0 + dr, c0 + dc));
            effects.push({ kind: 'blast', r: r0, c: c0, rad: 2, t: pa.t });
            return { cells, used, effects, cheer: 'Big bang!' };
        }
        return { cells, used, effects, cheer: null }; // both just go off
    };

    // goal met with moves left → leftover moves turn into striped candies that fire
    const finale = async (g) => {
        say('Sweet finale!');
        playSound('combo', { shakeScreen: false });
        await wait(900);
        while (movesRef.current > 0) {
            const n = Math.min(movesRef.current, 12);
            const picks = [];
            for (let i = 0; i < n; i++) {
                const free = [];
                for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (!g[r][c].sp && !picks.some(([pr, pc]) => pr === r && pc === c)) free.push([r, c]);
                if (!free.length) break;
                const [r, c] = free[rnd(free.length)];
                picks.push([r, c]);
                g = g.map(row => row.slice());
                g[r][c] = { ...g[r][c], sp: Math.random() < 0.5 ? 'h' : 'v' };
                setGrid(g);
                setMoves(m => m - 1);
                setScore(x => x + 150);
                playSound('pop', { haptic: false, shakeScreen: false });
                await wait(110);
            }
            if (!picks.length) { setScore(x => x + movesRef.current * 150); setMoves(0); break; }
            g = await resolve(g, null, { cells: picks.map(p => key(...p)) });
        }
        return g;
    };

    const endIfOver = async (g) => {
        if (goalDone()) {
            if (movesRef.current > 0) await finale(g);
            const st = Math.max(1, starsFor(scoreRef.current));
            const lv = specRef.current.lv;
            setProgress(p => {
                const np = { unlocked: Math.max(p.unlocked, lv + 1), stars: { ...p.stars, [lv]: Math.max(p.stars[lv] || 0, st) } };
                saveProgress(np);
                return np;
            });
            setResult({ win: true, stars: st });
            { const f = readFails(); if (f[lv]) { delete f[lv]; writeFails(f); } }
            reportGame('win', { bonus: st * 20 });
            playSound('win');
            [0.25, 0.5, 0.75].forEach((fx, i) => setTimeout(() => burst(window.innerWidth * fx, window.innerHeight * 0.3, { count: 32, spread: 150, colors: SWEET_COLORS }), i * 160));
        } else if (movesRef.current <= 0) {
            const s = specRef.current;
            const left = leftNow();
            const close = s.kind === 'collect' ? left <= Math.max(2, Math.ceil(s.count * 0.2))
                : s.kind === 'frost' ? left <= 3 : left <= s.stars[0] * 0.15;
            setResult({ win: false, stars: 0, close });
            { const f = readFails(); f[s.lv] = (f[s.lv] || 0) + 1; writeFails(f); }
            reportGame('lose');
            if (close) nearMiss(window.innerWidth / 2, window.innerHeight * 0.3);
            playSound('lose');
        }
    };

    const trySwap = async (a, b) => {
        if (busy || result) return;
        setSelected(null);
        const g = gridRef.current.map(row => row.slice());
        const pa = g[a[0]][a[1]], pb = g[b[0]][b[1]];
        const valid = swapValid(g, a, b);
        [g[a[0]][a[1]], g[b[0]][b[1]]] = [pb, pa];
        setBusy(true);
        setGrid(g);
        playSound('move', { haptic: false, shakeScreen: false });
        await wait(170);
        if (!valid) {
            [g[a[0]][a[1]], g[b[0]][b[1]]] = [pa, pb];
            setGrid(g.map(row => row.slice()));
            setShakeIds([pa.id, pb.id]);
            playSound('error', { shakeScreen: false });
            setTimeout(() => setShakeIds([]), 320);
            setBusy(false);
            return;
        }
        setMoves(m => m - 1);
        let forced = null;
        if (pa.sp === 'bomb' || pb.sp === 'bomb' || (isSpecial(pa) && isSpecial(pb))) {
            forced = comboFor(g, a, b);
            if (forced.cheer) say(forced.cheer);
            setGrid(g.map(row => row.slice()));
            await wait(120);
        }
        const ng = await resolve(g, [a, b], forced);
        // last-moves tension
        if (!goalDone()) {
            if (movesRef.current === 5) popText('5 moves left!', { y: boardTop() + 40, size: 28, tone: 'pink', duration: 1 });
            else if (movesRef.current === 1) { popText('LAST MOVE!', { y: boardTop() + 40, size: 38, tone: 'red', duration: 1.1 }); playSound('tick', { shakeScreen: false }); }
        }
        await endIfOver(ng);
        setBusy(false);
    };

    // ── input: swipe, or tap one candy then a neighbour ─────────
    const onDown = (r, c, e) => { drag.current = { r, c, x: e.clientX, y: e.clientY, done: false }; };
    const onMove = (e) => {
        const d = drag.current;
        if (!d || d.done) return;
        const dx = e.clientX - d.x, dy = e.clientY - d.y;
        if (Math.max(Math.abs(dx), Math.abs(dy)) < size * 0.32) return;
        d.done = true;
        const [tr, tc] = Math.abs(dx) > Math.abs(dy) ? [d.r, d.c + Math.sign(dx)] : [d.r + Math.sign(dy), d.c];
        if (inB(tr, tc)) trySwap([d.r, d.c], [tr, tc]);
    };
    const onUp = () => {
        const d = drag.current;
        drag.current = null;
        if (!d || d.done || busy || result) return;
        if (selected && Math.abs(selected[0] - d.r) + Math.abs(selected[1] - d.c) === 1) trySwap(selected, [d.r, d.c]);
        else setSelected(selected && selected[0] === d.r && selected[1] === d.c ? null : [d.r, d.c]);
    };

    // ── screens ────────────────────────────────────────────────
    if (screen === 'map') {
        return <><CandyDefs /><LevelMap progress={progress} onPick={openLevel} onBack={() => navigate('/')} /></>;
    }

    const goalLeft = spec.kind === 'collect' ? Math.max(0, spec.count - collected) : spec.kind === 'frost' ? frostLeft(frost) : Math.max(0, spec.stars[0] - score);
    const goalMet = goalLeft === 0;
    const barMax = spec.stars[2] * 1.05;
    const cells = [];
    grid.forEach((row, r) => row.forEach((p, c) => p && cells.push({ p, r, c })));
    const isHint = (r, c) => hint && hint.some(([hr, hc]) => hr === r && hc === c);
    const candySize = size * 0.88;

    return (
        <div className="fixed inset-0 flex flex-col text-white select-none overflow-hidden bg-[radial-gradient(ellipse_at_top,#ff8cc0_0%,#b23a86_32%,#4a0f4f_70%,#1b0630_100%)]"
            onPointerMove={onMove} onPointerUp={onUp}>
            <CandyDefs />
            {/* HUD */}
            <header className="px-3 pt-[max(env(safe-area-inset-top),10px)]">
                <div className="flex items-stretch gap-2">
                    <div className="flex flex-col gap-1">
                        <button onClick={() => setScreen('map')} className="flex-1 px-2.5 rounded-xl bg-black/25 border border-white/20 grid place-items-center" aria-label="Level map"><MapIcon size={18} /></button>
                        <button onClick={() => setHowOpen(true)} className="flex-1 px-2.5 rounded-xl bg-black/25 border border-white/20 grid place-items-center" aria-label="How to play"><CircleHelp size={18} /></button>
                    </div>
                    <div className={`text-center px-3 py-1 rounded-2xl border min-w-[66px] ${moves <= 3 && !goalMet && !result ? 'sm-pulse bg-rose-500/30 border-yellow-300/70' : 'bg-black/25 border-white/20'}`}>
                        <div className="text-[9px] font-black uppercase tracking-widest text-pink-100/80">Moves</div>
                        <div className={`font-display text-2xl font-black leading-tight ${moves <= 3 ? 'text-yellow-300' : ''}`}>{moves}</div>
                    </div>
                    <div className="flex-1 rounded-2xl bg-black/25 border border-white/20 px-3 py-1.5 flex items-center gap-2.5">
                        <div ref={goalRef} className="relative w-10 h-10 grid place-items-center shrink-0">
                            {spec.kind === 'collect' ? <Candy t={spec.t} sp={null} size={36} /> : spec.kind === 'frost'
                                ? <div className="relative w-8 h-8"><Frost layers={1} size={32} /></div>
                                : <Star size={30} className="fill-yellow-300 text-yellow-500" />}
                            {goalMet && <span className="absolute -right-1 -bottom-1 w-5 h-5 rounded-full bg-emerald-500 border-2 border-white grid place-items-center"><Check size={12} strokeWidth={4} /></span>}
                        </div>
                        <div className="min-w-0 leading-tight">
                            <div className="text-[10px] font-black uppercase tracking-widest text-pink-100/80">Level {spec.lv}</div>
                            <div className="font-display text-xl font-black">{goalMet ? 'Done!' : spec.kind === 'score' ? goalLeft.toLocaleString('en-IN') : goalLeft}</div>
                        </div>
                        <div className="ml-auto text-right leading-tight">
                            <div className="text-[9px] font-black uppercase tracking-widest text-pink-100/80">Score</div>
                            <div className="font-display text-lg font-black">{score.toLocaleString('en-IN')}</div>
                        </div>
                    </div>
                </div>
                {/* star bar */}
                <div className="relative mt-2 mx-1 h-3.5 rounded-full bg-black/35 border border-white/15">
                    <motion.div className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-yellow-200 via-amber-300 to-orange-400 shadow-[0_0_10px_rgba(255,200,80,0.6)]"
                        animate={{ width: `${Math.min(1, score / barMax) * 100}%` }} transition={{ type: 'spring', stiffness: 120, damping: 20 }} />
                    {spec.stars.map((sv, i) => (
                        <motion.span key={i} id={`sm-star-${i}`} className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2" style={{ left: `${(sv / barMax) * 100}%` }}
                            animate={{ scale: score >= sv ? [1, 1.6, 1.15] : 1 }} transition={{ duration: 0.45 }}>
                            <Star size={20} className={score >= sv ? 'fill-yellow-300 text-amber-600 drop-shadow' : 'fill-[#3a1240] text-white/50'} />
                        </motion.span>
                    ))}
                </div>
            </header>

            {/* board */}
            <div className="flex-1 grid place-items-center">
                <div className="relative rounded-[22px] p-2 bg-[#2a0b3d]/70 border border-white/25 shadow-[0_24px_50px_-12px_rgba(0,0,0,0.7),inset_0_1px_0_rgba(255,255,255,0.25)]">
                    <div ref={boardRef} className="relative" style={{ width: size * N, height: size * N }}>
                        {Array.from({ length: N * N }, (_, i) => {
                            const r = Math.floor(i / N), c = i % N;
                            return (
                                <div key={i} className="absolute" style={{ left: c * size, top: r * size, width: size, height: size }}>
                                    <div className="absolute inset-[1px] rounded-[9px]" style={{ background: (r + c) % 2 ? 'rgba(255,255,255,0.11)' : 'rgba(255,255,255,0.06)' }} />
                                    <Frost layers={frost[r][c]} size={size} />
                                    {selected && selected[0] === r && selected[1] === c && <div className="absolute inset-[1px] rounded-[9px] border-2 border-white/90 shadow-[0_0_12px_rgba(255,255,255,0.7)]" />}
                                </div>
                            );
                        })}
                        <div className="absolute inset-0 overflow-hidden rounded-[10px]" style={{ zIndex: 2 }}>
                        {cells.map(({ p, r, c }) => (
                            <motion.div key={p.id} className="absolute left-0 top-0 grid place-items-center touch-none"
                                initial={{ x: c * size, y: (p.fromR ?? -1) * size, opacity: p.fromR < 0 ? 0 : 1 }}
                                animate={{
                                    x: c * size, y: r * size,
                                    opacity: clearing.has(p.id) ? 0 : 1,
                                    scale: clearing.has(p.id) ? 1.3 : isHint(r, c) ? [1, 1.13, 1] : 1,
                                }}
                                transition={{
                                    x: { type: 'spring', stiffness: 520, damping: 34 },
                                    y: { type: 'spring', stiffness: 380, damping: 26 },
                                    opacity: { duration: 0.18 },
                                    scale: isHint(r, c) ? { repeat: Infinity, duration: 0.9 } : { duration: 0.2 },
                                }}
                                style={{ width: size, height: size, zIndex: 2, willChange: 'transform' }}
                                onPointerDown={(e) => onDown(r, c, e)}>
                                <div className={shakeIds.includes(p.id) ? 'sm-shake' : undefined}>
                                    <Candy t={p.t} sp={p.sp} size={candySize} />
                                </div>
                            </motion.div>
                        ))}
                        </div>

                        {/* effects */}
                        <div className="absolute inset-0 pointer-events-none" style={{ zIndex: 3 }}>
                            {fx.map(e => {
                                if (e.kind === 'beam') {
                                    const col = CANDY[e.t]?.light || '#fff';
                                    return (
                                        <motion.div key={e.id} className="absolute rounded-full"
                                            style={e.dir === 'h'
                                                ? { left: -6, width: size * N + 12, top: e.i * size + size * 0.28, height: size * 0.44, background: `linear-gradient(90deg,transparent,${col},#fff,${col},transparent)` }
                                                : { top: -6, height: size * N + 12, left: e.i * size + size * 0.28, width: size * 0.44, background: `linear-gradient(180deg,transparent,${col},#fff,${col},transparent)` }}
                                            initial={e.dir === 'h' ? { scaleX: 0.1, opacity: 0.95 } : { scaleY: 0.1, opacity: 0.95 }}
                                            animate={e.dir === 'h' ? { scaleX: 1, opacity: 0 } : { scaleY: 1, opacity: 0 }}
                                            transition={{ duration: 0.45, ease: 'easeOut' }} />
                                    );
                                }
                                if (e.kind === 'blast') {
                                    const d = (e.rad * 2 + 1) * size;
                                    return (
                                        <motion.div key={e.id} className="absolute rounded-full"
                                            style={{ left: e.c * size + size / 2 - d / 2, top: e.r * size + size / 2 - d / 2, width: d, height: d,
                                                background: e.rainbow ? 'radial-gradient(circle,#fff 0%,rgba(255,220,120,0.8) 30%,rgba(255,120,200,0.5) 55%,transparent 72%)' : `radial-gradient(circle,#fff 0%,${CANDY[e.t]?.light || '#fff'} 35%,transparent 70%)` }}
                                            initial={{ scale: 0.2, opacity: 1 }} animate={{ scale: 1.15, opacity: 0 }} transition={{ duration: 0.5, ease: 'easeOut' }} />
                                    );
                                }
                                if (e.kind === 'dart') {
                                    return (
                                        <motion.div key={e.id} className="absolute grid place-items-center" style={{ width: size, height: size, left: 0, top: 0 }}
                                            initial={{ x: e.from[1] * size, y: e.from[0] * size, scale: 1 }}
                                            animate={{ x: [e.from[1] * size, (e.from[1] + e.to[1]) / 2 * size, e.to[1] * size], y: [e.from[0] * size, Math.min(e.from[0], e.to[0]) * size - size * 1.2, e.to[0] * size], scale: [1, 1.3, 0.6], opacity: [1, 1, 0] }}
                                            transition={{ duration: 0.5, ease: 'easeInOut' }}>
                                            <Candy t={e.t} sp="flutter" size={candySize} />
                                        </motion.div>
                                    );
                                }
                                if (e.kind === 'shard') {
                                    return Array.from({ length: e.n }, (_, i) => {
                                        const ang = (i / e.n) * Math.PI * 2 + e.r;
                                        const dist = size * (0.6 + ((e.c + i) % 3) * 0.25);
                                        return (
                                            <span key={`${e.id}-${i}`} className="absolute bb-shard rounded-[3px]"
                                                style={{ left: e.c * size + size / 2 - 4, top: e.r * size + size / 2 - 4, width: 8, height: 8, background: e.color,
                                                    boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.7)',
                                                    '--dx': `${Math.cos(ang) * dist}px`, '--dy': `${Math.sin(ang) * dist - 20}px`, '--rot': `${(i * 97) % 360}deg` }} />
                                        );
                                    });
                                }
                                if (e.kind === 'pts') {
                                    return (
                                        <motion.div key={e.id} className="absolute font-display font-black text-lg text-white whitespace-nowrap"
                                            style={{ left: e.c * size + size / 2, top: e.r * size, textShadow: '0 2px 0 rgba(120,20,80,0.8), 0 0 8px rgba(255,255,255,0.5)' }}
                                            initial={{ x: '-50%', y: 0, opacity: 0, scale: 0.6 }} animate={{ x: '-50%', y: -34, opacity: [0, 1, 1, 0], scale: 1 }} transition={{ duration: 0.85 }}>
                                            {e.text}
                                        </motion.div>
                                    );
                                }
                                return null;
                            })}
                        </div>
                    </div>
                    <AnimatePresence>
                        {banner && (
                            <motion.div key={banner.id} initial={{ scale: 0.4, opacity: 0, rotate: -6 }} animate={{ scale: 1, opacity: 1, rotate: -3 }} exit={{ opacity: 0, y: -24 }}
                                transition={{ type: 'spring', stiffness: 380, damping: 18 }}
                                className="absolute inset-0 grid place-items-center pointer-events-none" style={{ zIndex: 5 }}>
                                <span className="font-display text-[min(42px,10vw)] leading-tight text-center font-black italic text-transparent bg-clip-text bg-gradient-to-b from-white via-yellow-200 to-pink-300 px-4"
                                    style={{ WebkitTextStroke: '2px rgba(131,24,67,0.75)', filter: 'drop-shadow(0 4px 0 rgba(0,0,0,0.35))' }}>{banner.text}</span>
                            </motion.div>
                        )}
                    </AnimatePresence>
                </div>
            </div>
            <style>{`@keyframes sm-pulse{0%,100%{transform:scale(1)}50%{transform:scale(1.08)}} .sm-pulse{animation:sm-pulse .8s ease-in-out infinite}`}</style>
            <div className="flex justify-center pb-[max(env(safe-area-inset-bottom),14px)] px-6">
                <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-black/30 border border-white/20 text-[13px] font-bold text-pink-50">
                    <span className="text-[10px] font-black tracking-widest text-pink-200/80">GOAL</span> {goalMet ? 'Done! Keep matching for stars ⭐' : goalText(spec)}
                </div>
            </div>

            {/* goal flyers */}
            <div className="fixed inset-0 pointer-events-none" style={{ zIndex: 20 }}>
                {flyers.map(f => (
                    <motion.div key={f.id} className="absolute" style={{ left: 0, top: 0, width: 30, height: 30 }}
                        initial={{ x: f.x - 15, y: f.y - 15, scale: 1, opacity: 1 }}
                        animate={{ x: [f.x - 15, (f.x + f.tx) / 2 - 15 + 30, f.tx - 15], y: [f.y - 15, Math.min(f.y, f.ty) - 40, f.ty - 15], scale: [1, 1.2, 0.5], opacity: [1, 1, 0.2] }}
                        transition={{ duration: 0.65, delay: f.delay, ease: 'easeIn' }}>
                        <Candy t={f.t} sp={null} size={30} />
                    </motion.div>
                ))}
            </div>

            {/* pre-level card */}
            <AnimatePresence>
                {screen === 'intro' && (
                    <motion.div className="absolute inset-0 grid place-items-center bg-black/55 px-6" style={{ zIndex: 30 }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                        <motion.div initial={{ y: -40, scale: 0.9 }} animate={{ y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 20 }}
                            className="relative w-full max-w-xs rounded-[28px] p-[3px] bg-gradient-to-b from-white via-pink-200 to-pink-400 shadow-2xl">
                            <div className="rounded-[25px] bg-gradient-to-b from-[#fff4f9] to-[#ffd9ea] text-[#5b0f3e] px-5 pt-5 pb-6 text-center">
                                <div className="font-display text-3xl font-black text-[#e0287a]" style={{ textShadow: '0 2px 0 #fff' }}>Level {spec.lv}</div>
                                <div className="flex justify-center gap-1 mt-1">{[1, 2, 3].map(s => <Star key={s} size={22} className={s <= (progress.stars[spec.lv] || 0) ? 'fill-yellow-300 text-amber-500' : 'fill-pink-200 text-pink-300'} />)}</div>
                                <div className="mt-4 flex items-center gap-3 rounded-2xl bg-white/80 border border-pink-200 px-4 py-3 text-left">
                                    <div className="w-11 h-11 grid place-items-center shrink-0">
                                        {spec.kind === 'collect' ? <Candy t={spec.t} sp={null} size={40} /> : spec.kind === 'frost' ? <div className="relative w-9 h-9"><Frost layers={2} size={36} /></div> : <Star size={34} className="fill-yellow-300 text-amber-500" />}
                                    </div>
                                    <div>
                                        <div className="text-[10px] font-black uppercase tracking-widest text-pink-500">Goal</div>
                                        <div className="font-bold leading-snug">{goalText(spec)}</div>
                                        <div className="text-xs text-pink-700/70 font-semibold">in {spec.moves} moves{spec.bonus ? <span className="ml-1 text-emerald-600 font-black">(+{spec.bonus} bonus!)</span> : null}</div>
                                    </div>
                                </div>
                                <button onClick={() => startLevel(spec)} className="mt-5 w-full py-3.5 rounded-2xl font-display text-xl font-black text-white bg-gradient-to-b from-[#ff6fae] to-[#e0287a] shadow-[0_5px_0_#9c1050] active:translate-y-1 active:shadow-[0_1px_0_#9c1050] flex items-center justify-center gap-2">
                                    <Play size={20} className="fill-white" /> Play
                                </button>
                                <button onClick={() => setScreen('map')} className="mt-3 text-sm font-bold text-pink-700/70">Back to map</button>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* first-time how-to card */}
            <AnimatePresence>
                {howOpen && screen === 'play' && (
                    <motion.div className="absolute inset-0 grid place-items-center bg-black/55 px-6" style={{ zIndex: 40 }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={closeHow}>
                        <motion.div initial={{ scale: 0.85, y: 20 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 20 }} onClick={e => e.stopPropagation()}
                            className="w-full max-w-xs rounded-[28px] p-[3px] bg-gradient-to-b from-white via-pink-200 to-pink-400 shadow-2xl">
                            <div className="rounded-[25px] bg-gradient-to-b from-[#fff4f9] to-[#ffd9ea] text-[#5b0f3e] px-5 pt-5 pb-5">
                                <div className="text-center font-display text-2xl font-black text-[#e0287a]">How to play</div>
                                {[['👆', 'Swipe a sweet into its neighbour to line up 3 or more of the same.'],
                                    ['✨', 'Match 4 or 5 to make special sweets — swap two specials together for a mega combo!'],
                                    ['🎯', 'Finish the goal before your moves run out. Spare moves become bonus points.']].map(([ic, t]) => (
                                    <div key={t} className="mt-3 flex items-start gap-3">
                                        <span className="shrink-0 w-9 h-9 rounded-xl grid place-items-center bg-white border border-pink-200 text-lg">{ic}</span>
                                        <span className="text-[13px] font-semibold leading-snug pt-0.5">{t}</span>
                                    </div>
                                ))}
                                <button onClick={closeHow} className="mt-5 w-full py-3 rounded-2xl font-display text-xl font-black text-white bg-gradient-to-b from-[#ff6fae] to-[#e0287a] shadow-[0_5px_0_#9c1050]">Play</button>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* result card */}
            {result && (
                <div className="absolute inset-0 grid place-items-center bg-black/55 px-6" style={{ zIndex: 30 }}>
                    <motion.div initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="w-full max-w-xs rounded-[28px] p-[3px] bg-gradient-to-b from-white via-pink-200 to-pink-400 shadow-2xl">
                        <div className="rounded-[25px] bg-gradient-to-b from-[#fff4f9] to-[#ffd9ea] text-[#5b0f3e] px-5 pt-5 pb-6 text-center">
                            <div className="font-display text-3xl font-black text-[#e0287a]">{result.win ? 'Level complete!' : result.close ? 'SO CLOSE!' : 'Out of moves'}</div>
                            <div className="flex justify-center items-end gap-1 my-4">
                                {[1, 2, 3].map(i => (
                                    <motion.span key={i} initial={{ scale: 0, rotate: -40 }} animate={{ scale: i <= result.stars ? 1 : 0.85, rotate: 0 }} transition={{ delay: 0.25 + i * 0.28, type: 'spring', stiffness: 300, damping: 12 }}
                                        onAnimationComplete={() => { if (i <= result.stars) playSound('coin', { shakeScreen: false }); }}>
                                        <Star size={i === 2 ? 52 : 42} className={i <= result.stars ? 'fill-yellow-300 text-amber-500 drop-shadow' : 'fill-pink-200 text-pink-300'} />
                                    </motion.span>
                                ))}
                            </div>
                            <div className="text-sm font-bold text-pink-700/70">Score</div>
                            <div className="font-display text-3xl font-black">{score.toLocaleString('en-IN')}</div>
                            {!result.win && (
                                <div className={`mt-2 rounded-xl px-3 py-1.5 text-sm font-bold ${result.close ? 'bg-amber-100 border border-amber-300 text-amber-800' : 'text-pink-700/80'}`}>
                                    {result.close ? `Only ${spec.kind === 'score' ? goalLeft.toLocaleString('en-IN') + ' points' : goalLeft} left — you nearly had it!` : `${goalText(spec)} — ${goalLeft} to go`}
                                </div>
                            )}
                            {result.win && result.stars < 3 && (
                                <div className="mt-2 rounded-xl px-3 py-1.5 bg-white/70 border border-pink-200 text-[13px] font-bold text-pink-700">
                                    🎯 {Math.max(0, spec.stars[result.stars] - score).toLocaleString('en-IN')} more points for {'★'.repeat(result.stars + 1)} — replay to get it
                                </div>
                            )}
                            <div className="mt-5 flex gap-2">
                                <button onClick={() => setScreen('map') || setResult(null)} className="flex-1 py-3 rounded-2xl font-black bg-white border-2 border-pink-300 text-pink-600 flex items-center justify-center gap-1.5"><MapIcon size={18} /> Map</button>
                                <button onClick={() => (result.win ? openLevel(spec.lv + 1) : startLevel(levelSpec(spec.lv))) || setResult(null)}
                                    className="flex-[1.4] py-3 rounded-2xl font-display text-lg font-black text-white bg-gradient-to-b from-[#ff6fae] to-[#e0287a] shadow-[0_4px_0_#9c1050] flex items-center justify-center gap-1.5">
                                    {result.win ? <>Next <Play size={16} className="fill-white" /></> : <><RotateCcw size={18} /> Retry</>}
                                </button>
                            </div>
                        </div>
                    </motion.div>
                </div>
            )}
        </div>
    );
}
