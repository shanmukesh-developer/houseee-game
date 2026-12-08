import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Undo2, RotateCcw, Plus, Lightbulb, CircleHelp, Play, Pause, House, ChevronRight } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { playSound, shake } from '../utils/audio';
import { reportGame } from '../utils/rewards';
import { comboSound, burst, popText, praise, ringBurst } from '../utils/rush';

// ── Color Pour: sort the coloured water so every glass holds one colour ──
// Endless levels. Every level is generated from a seed and checked by a solver
// before you see it, so it is always solvable. Stress-free: no timer, no fail,
// unlimited undo, free hints and one free extra glass per level.

const CAP = 4;
const LEVEL_KEY = 'sv_pour_level';
const SEEN_KEY = 'sv_seen_colorpour';

const COLORS = [
    { base: '#ff3b5c', light: '#ffb3c1', dark: '#a3001f', name: 'Ruby' },
    { base: '#ff8a1f', light: '#ffd3a1', dark: '#a84a00', name: 'Tangerine' },
    { base: '#ffd60a', light: '#fff3a8', dark: '#a68a00', name: 'Sunshine' },
    { base: '#4ade3b', light: '#c8f9bd', dark: '#1d7a12', name: 'Lime' },
    { base: '#14c8a8', light: '#a8f5e6', dark: '#066b5a', name: 'Lagoon' },
    { base: '#38b6ff', light: '#b8e5ff', dark: '#0a5f99', name: 'Sky' },
    { base: '#4f5bff', light: '#c0c4ff', dark: '#1c249e', name: 'Royal' },
    { base: '#a855f7', light: '#e3c7ff', dark: '#5b1a9e', name: 'Grape' },
    { base: '#ff5fc8', light: '#ffc4ec', dark: '#a3127a', name: 'Bubblegum' },
    { base: '#8b5a3c', light: '#e0bfa6', dark: '#4a2a16', name: 'Cocoa' },
];

const readNum = (k, d) => { try { const v = +localStorage.getItem(k); return v > 0 ? v : d; } catch { return d; } };
const writeNum = (k, v) => { try { localStorage.setItem(k, String(v)); } catch { /* ignore */ } };

function seeded(seed) {
    let s = seed >>> 0;
    return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

// gentle ramp: 3 colours for the first levels, +1 every 3 levels, plateau at 9
const colorsFor = (lv) => Math.min(9, 3 + Math.floor((lv - 1) / 3));

const isDone = (t) => t.length === 0 || (t.length === CAP && t.every(c => c === t[0]));
const topRun = (t) => { if (!t.length) return 0; const top = t[t.length - 1]; let n = 1; while (n < t.length && t[t.length - 1 - n] === top) n++; return n; };
const canPour = (a, b) => a.length > 0 && b.length < CAP && !(a.length === CAP && topRun(a) === CAP) && (b.length === 0 || b[b.length - 1] === a[a.length - 1]);

const exactKey = (t) => t.map(x => x.map(c => String.fromCharCode(65 + c)).join('')).join('|');

function listUsefulMoves(t) {
    const out = [];
    for (let i = 0; i < t.length; i++) {
        const a = t[i];
        if (!a.length || (isDone(a) && a.length === CAP)) continue;
        const run = topRun(a), top = a[a.length - 1];
        let triedEmpty = false;
        for (let j = 0; j < t.length; j++) {
            if (i === j) continue;
            const b = t[j];
            if (b.length >= CAP || (b.length && b[b.length - 1] !== top)) continue;
            if (!b.length) {
                if (run === a.length || triedEmpty) continue; // pointless or symmetric
                triedEmpty = true;
            }
            const n = Math.min(run, CAP - b.length);
            let score = 0;
            if (b.length > 0) {
                const completes = b.length + n === CAP && topRun(b) === b.length;
                score = completes ? 4 : n === a.length ? 3 : 2;
            } else {
                score = 1;
            }
            out.push({ move: [i, j], n, top, score });
        }
    }
    out.sort((a, b) => b.score - a.score);
    return out;
}

// depth-first solver with memo & move ordering; returns { path, timedOut }
function solveWithStatus(start, budget = 80000) {
    const seen = new Set();
    const path = [];
    let nodes = 0;
    let timedOut = false;
    const key = (t) => t.map(x => x.map(c => String.fromCharCode(65 + c)).join('')).sort().join('|');
    const dfs = (t) => {
        if (t.every(isDone)) return true;
        if (++nodes > budget) { timedOut = true; return false; }
        const k = key(t);
        if (seen.has(k)) return false;
        seen.add(k);
        const candidates = listUsefulMoves(t);
        for (let m = 0; m < candidates.length; m++) {
            const { move: [i, j], n, top } = candidates[m];
            const a = t[i], b = t[j];
            const nt = t.slice();
            nt[i] = a.slice(0, a.length - n);
            nt[j] = b.concat(Array(n).fill(top));
            path.push([i, j]);
            if (dfs(nt)) return true;
            path.pop();
            if (timedOut) return false;
        }
        return false;
    };
    const found = dfs(start.map(x => x.slice()));
    return { path: found ? path : null, timedOut: !found && timedOut };
}

function buildHintMap(start, path) {
    const map = new Map();
    const cur = start.map(x => x.slice());
    for (const [from, to] of path) {
        map.set(exactKey(cur), [from, to]);
        const a = cur[from], b = cur[to];
        const n = Math.min(topRun(a), CAP - b.length);
        const top = a[a.length - 1];
        cur[from] = a.slice(0, a.length - n);
        cur[to] = b.concat(Array(n).fill(top));
    }
    return map;
}

function isStuckState(p) {
    if (p.every(isDone)) return false;
    if (listUsefulMoves(p).length === 0) return true;
    // Bounded probe catches 2-cycles (back-and-forth pours between two half-full glasses)
    // and small dead-end loops where all reachable states exhaust quickly without solving.
    const probe = solveWithStatus(p, 250);
    return !probe.path && !probe.timedOut;
}

const genCache = new Map();
function makeLevel(lv) {
    if (genCache.has(lv)) return genCache.get(lv);
    const nColors = colorsFor(lv);
    // each level picks its own set of colours so the palette keeps changing
    const pr = seeded(lv * 31 + 7);
    const palette = COLORS.map((_, i) => i).sort(() => pr() - 0.5).slice(0, nColors);
    for (let attempt = 0; attempt < 24; attempt++) {
        const r = seeded(lv * 1009 + attempt * 7919 + 1);
        const units = [];
        palette.forEach(c => { for (let k = 0; k < CAP; k++) units.push(c); });
        for (let k = units.length - 1; k > 0; k--) { const j = Math.floor(r() * (k + 1)); [units[k], units[j]] = [units[j], units[k]]; }
        const tubes = [];
        for (let i = 0; i < nColors; i++) tubes.push(units.slice(i * CAP, i * CAP + CAP));
        if (tubes.some(t => t.every(c => c === t[0]))) continue; // no pre-sorted glass
        tubes.push([], []);
        const { path } = solveWithStatus(tubes, 25000);
        if (path) {
            const L = { lv, tubes, par: path.length, nColors, hintMap: buildHintMap(tubes, path) };
            genCache.set(lv, L);
            return L;
        }
    }
    // fallback (practically never): a guaranteed-solvable swapped layout
    const tubes = palette.map(c => [c, c, c, c]);
    for (let i = 0; i + 1 < tubes.length; i += 2) { const a = tubes[i], b = tubes[i + 1]; [a[3], b[3]] = [b[3], a[3]]; }
    tubes.push([], []);
    const { path } = solveWithStatus(tubes, 10000);
    const L = { lv, tubes, par: path ? path.length : 4, nColors, hintMap: path ? buildHintMap(tubes, path) : null };
    genCache.set(lv, L);
    return L;
}

let uidN = 1;
const withIds = (tubes) => tubes.map(t => t.map(c => ({ c, id: uidN++ })));
const plain = (tubes) => tubes.map(t => t.map(u => u.c));

// ── visuals ──
// Bokeh lights are painted ONCE as one static background (they used to be 14 separately
// animated layers, which cost a lot of GPU fill-rate at 120 Hz on phones).
const BOKEH_BG = Array.from({ length: 14 }, (_, i) => {
    const x = (i * 37) % 100, y = (i * 53) % 100, sz = 40 + (i * 29) % 90, c = COLORS[i % COLORS.length].base;
    return `radial-gradient(${sz / 2}px ${sz / 2}px at calc(${x}% + ${sz / 2}px) calc(${y}% + ${sz / 2}px), ${c}33 0%, transparent 70%)`;
}).join(', ');
const Backdrop = memo(function Backdrop() {
    return (
        <div className="fixed inset-0 -z-10 overflow-hidden pointer-events-none" aria-hidden style={{ transform: 'translateZ(0)', contain: 'strict' }}>
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,#1d6f8f_0%,#0d2f4f_45%,#071427_100%)]" />
            <div className="absolute inset-x-0 bottom-0 h-1/2 bg-[radial-gradient(ellipse_at_bottom,rgba(56,182,255,0.18),transparent_70%)]" />
            <div className="absolute inset-0" style={{ backgroundImage: BOKEH_BG }} />
        </div>
    );
});

const Glass = memo(function Glass({ i, tube, w, h, selected, done, hint, shaking, onTapIdx, setRef, hidden }) {
    const segH = (h * 0.8) / CAP;
    return (
        <motion.button
            ref={(el) => setRef(i, el)}
            type="button"
            data-fx="off"
            onPointerDown={() => onTapIdx(i)}
            className={`relative touch-manipulation ${shaking ? 'sm-shake' : ''}`}
            // own GPU layer: lifting / liquid animations repaint only this glass, never the screen
            style={{ width: w, height: h + 18, opacity: hidden ? 0 : 1, willChange: 'transform', contain: 'layout paint' }}
            animate={{ y: selected ? -18 : 0 }}
            transition={{ type: 'spring', stiffness: 520, damping: 26 }}
            aria-label="glass"
        >
            <GlassBody tube={tube} w={w} h={h} segH={segH} done={done} hint={hint} />
        </motion.button>
    );
});

function GlassBody({ tube, w, h, segH, done, hint }) {
    const r = w / 2;
    const glow = done && tube.length ? COLORS[tube[0].c].base : hint ? '#fde047' : null;
    return (
        <div className="absolute left-0 bottom-0" style={{ width: w, height: h }}>
            {/* soft floor shadow */}
            <span className="absolute left-1/2 -translate-x-1/2 rounded-[50%]" style={{ bottom: -8, width: w * 1.1, height: 12, background: 'radial-gradient(ellipse, rgba(0,0,0,0.45), transparent 70%)' }} />
            {glow && <span className={`${hint ? 'cp-glow ' : ''}absolute -inset-2 rounded-b-full rounded-t-xl`} style={{ boxShadow: `0 0 22px 4px ${glow}aa`, opacity: hint ? undefined : 0.75 }} />}
            {/* liquid */}
            <div className="absolute overflow-hidden" style={{ left: 4, right: 4, bottom: 4, top: h * 0.14, borderRadius: `3px 3px ${r}px ${r}px` }}>
                <AnimatePresence initial={false}>
                    {tube.map((u, i) => {
                        const C = COLORS[u.c];
                        const isTop = i === tube.length - 1;
                        return (
                            <motion.div key={u.id} className="absolute left-0 right-0"
                                style={{ bottom: i * segH - 0.5, height: segH + 1, transformOrigin: '50% 100%',
                                    background: `linear-gradient(90deg, ${C.dark} 0%, ${C.base} 30%, ${C.light} 52%, ${C.base} 70%, ${C.dark} 100%)` }}
                                initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} exit={{ scaleY: 0 }}
                                transition={{ duration: 0.32, ease: [0.2, 0.9, 0.3, 1.15] }}>
                                {isTop && <span className="absolute left-0 right-0 -top-[3px] h-[7px] rounded-[50%]" style={{ background: `linear-gradient(180deg, ${C.light}, ${C.base})`, opacity: 0.95 }} />}
                            </motion.div>
                        );
                    })}
                </AnimatePresence>
                {done && tube.length > 0 && [0, 1, 2].map(b => (
                    <span key={b} className="cp-bubble absolute rounded-full bg-white/60" style={{ left: `${25 + b * 22}%`, bottom: 6, width: 4 + b, height: 4 + b, animationDelay: `${b * 0.5}s` }} />
                ))}
            </div>
            {/* glass shell */}
            <div className="absolute inset-0 pointer-events-none" style={{ borderRadius: `6px 6px ${r}px ${r}px`, border: '2px solid rgba(220,245,255,0.7)', borderTopColor: 'transparent',
                background: 'linear-gradient(90deg, rgba(255,255,255,0.16), rgba(255,255,255,0.03) 40%, rgba(255,255,255,0.02) 60%, rgba(255,255,255,0.12))',
                boxShadow: 'inset 0 -6px 12px rgba(255,255,255,0.12), 0 6px 16px rgba(0,0,0,0.35)' }} />
            <span className="absolute pointer-events-none rounded-full" style={{ left: '18%', top: '14%', width: '13%', height: '62%', background: 'linear-gradient(180deg, rgba(255,255,255,0.55), rgba(255,255,255,0.05))' }} />
            {/* rim */}
            <span className="absolute pointer-events-none rounded-full" style={{ left: -3, right: -3, top: -3, height: 8, background: 'linear-gradient(180deg, #f0fbff, #9fd4ea)', boxShadow: '0 2px 4px rgba(0,0,0,0.3)' }} />
            {/* cork when sorted */}
            <AnimatePresence>
                {done && tube.length === CAP && (
                    <motion.span key="cork" className="absolute left-1/2 rounded-md"
                        style={{ top: -14, width: w * 0.62, height: 14, marginLeft: -(w * 0.31), background: 'linear-gradient(180deg,#e9b37a,#b07338 70%,#8a5426)', boxShadow: 'inset 0 2px 0 rgba(255,255,255,0.5), 0 2px 3px rgba(0,0,0,0.35)' }}
                        initial={{ y: -40, scale: 0.4, opacity: 0 }} animate={{ y: 0, scale: 1, opacity: 1 }} exit={{ opacity: 0 }}
                        transition={{ type: 'spring', stiffness: 420, damping: 14 }} />
                )}
            </AnimatePresence>
        </div>
    );
}

export default function ColorPour() {
    const navigate = useNavigate();
    const [lv, setLv] = useState(() => readNum(LEVEL_KEY, 1));
    const level = useMemo(() => makeLevel(lv), [lv]);
    const [tubes, setTubes] = useState(() => withIds(level.tubes));
    const [history, setHistory] = useState([]);
    const [sel, setSel] = useState(null);
    const [pour, setPour] = useState(null); // { from, to, color, dx, dy, rot, stream }
    const [shakeI, setShakeI] = useState(null);
    const [hint, setHint] = useState(null);
    const [extraUsed, setExtraUsed] = useState(false);
    const [won, setWon] = useState(false);
    const [moves, setMoves] = useState(0);
    const [paused, setPaused] = useState(false);
    const [howOpen, setHowOpen] = useState(() => { try { return !localStorage.getItem(SEEN_KEY); } catch { return false; } });
    const [vp, setVp] = useState({ w: window.innerWidth, h: window.innerHeight });
    const glassRefs = useRef([]);
    const hintCacheRef = useRef(level.hintMap || null);
    const wonRef = useRef(won);
    const howRef = useRef(howOpen);
    const pausedRef = useRef(paused);
    const streak = useRef(0);
    const busy = useRef(false);
    const timers = useRef([]);
    const later = useCallback((fn, ms) => { timers.current.push(setTimeout(fn, ms)); }, []);

    useEffect(() => { wonRef.current = won; }, [won]);
    useEffect(() => { howRef.current = howOpen; }, [howOpen]);
    useEffect(() => { pausedRef.current = paused; }, [paused]);

    useEffect(() => {
        const onR = () => setVp({ w: window.innerWidth, h: window.innerHeight });
        const onVis = () => {
            if (document.hidden && !wonRef.current && !howRef.current) setPaused(true);
        };
        const onKey = (e) => {
            if ((e.key === 'Escape' || e.key === 'p' || e.key === 'P') && !wonRef.current && !howRef.current) {
                setPaused(p => !p);
            }
        };
        window.addEventListener('resize', onR);
        document.addEventListener('visibilitychange', onVis);
        window.addEventListener('keydown', onKey);
        const list = timers.current;
        return () => {
            window.removeEventListener('resize', onR);
            document.removeEventListener('visibilitychange', onVis);
            window.removeEventListener('keydown', onKey);
            list.forEach(clearTimeout);
        };
    }, []);

    const startLevel = useCallback((n) => {
        timers.current.forEach(clearTimeout);
        timers.current = [];
        busy.current = false;
        streak.current = 0;
        const nextLevel = makeLevel(n);
        hintCacheRef.current = nextLevel.hintMap || null;
        setLv(n);
        writeNum(LEVEL_KEY, n);
        setTubes(withIds(nextLevel.tubes));
        setHistory([]);
        setSel(null);
        setPour(null);
        setHint(null);
        setExtraUsed(false);
        setWon(false);
        setPaused(false);
        setMoves(0);
    }, []);

    // layout: up to 6 glasses per row, sized from the screen
    const count = tubes.length;
    const perRow = count <= 5 ? count : Math.ceil(count / 2);
    const rows = Math.ceil(count / perRow);
    const gapX = 14;
    const w = Math.floor(Math.min(62, (Math.min(vp.w, 520) - 32 - gapX * (perRow - 1)) / perRow, ((vp.h - 300) / rows - 40) / 3.3));
    const h = Math.round(w * 3.3);

    const centerOf = (i) => {
        const r = glassRefs.current[i]?.getBoundingClientRect();
        return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2, top: r.top + 18, r } : { x: vp.w / 2, y: vp.h / 2, top: vp.h / 2, r: null };
    };

    const finishLevel = useCallback(() => {
        setWon(true);
        reportGame('win', { bonus: Math.min(40, 10 + lv) });
        playSound('win', { shakeScreen: false });
        comboSound(10, { base: 659.25 });
        [0.2, 0.5, 0.8].forEach((fx, i) => later(() => burst(window.innerWidth * fx, window.innerHeight * 0.35, { count: 34, spread: 160, colors: COLORS.map(c => c.base) }), i * 170));
        popText(lv % 5 === 0 ? 'BRILLIANT!' : 'ALL SORTED!', { size: 48, tone: 'cyan', duration: 1.3 });
    }, [lv, later]);

    const doPour = (from, to) => {
        const a = tubes[from], b = tubes[to];
        const pa = a.map(u => u.c), pb = b.map(u => u.c);
        if (!canPour(pa, pb)) {
            setShakeI(to);
            playSound('error', { shakeScreen: false });
            later(() => setShakeI(null), 320);
            setSel(tubes[to].length && !isDone(pb) ? to : null);
            return;
        }
        busy.current = true;
        setSel(null);
        setHint(null);
        const n = Math.min(topRun(pa), CAP - pb.length);
        const color = pa[pa.length - 1];
        const s = centerOf(from), t = centerOf(to);
        const dir = t.x >= s.x ? 1 : -1;
        const rot = dir * 72;
        // move the glass so its lip sits just above the target's mouth
        const dx = t.x - s.x - dir * 0.48 * h;
        const dy = (t.top - h * 0.12) - (s.top + h / 2) + 0.13 * h;
        playSound('move', { haptic: false, shakeScreen: false });
        const sx = s.r ? s.r.left : s.x - w / 2;
        const sy = s.r ? s.r.top : s.y - h / 2 - 18;
        setPour({ from, to, color, dx, dy, rot, stream: false, tx: t.x, ty: t.top, sx, sy });
        later(() => {
            // liquid moves while the stream is visible
            setHistory(hh => [...hh.slice(-80), tubes]);
            setMoves(m => m + 1);
            setTubes(cur => {
                const nt = cur.slice();
                const src = cur[from].slice();
                const moved = src.splice(src.length - n, n);
                nt[from] = src;
                nt[to] = cur[to].concat(moved.map(u => ({ ...u, id: uidN++ })));
                return nt;
            });
            setPour(p => p && { ...p, stream: true });
            playSound('draw', { haptic: false, shakeScreen: false });
        }, 280);
        later(() => setPour(p => p && { ...p, stream: false, back: true }), 280 + 420);
        later(() => {
            setPour(null);
            busy.current = false;
            // payoff: did this pour finish a glass?
            const after = pb.concat(Array(n).fill(color));
            if (after.length === CAP && after.every(c => c === after[0])) {
                streak.current += 1;
                const k = streak.current;
                const c = COLORS[color];
                comboSound(2 + k);
                burst(t.x, t.top, { count: 18 + k * 5, spread: 70 + k * 12, colors: [c.base, c.light, '#ffffff', '#fde047'] });
                ringBurst(t.x, t.top, { color: c.light, size: Math.max(44, w * 0.9), scale: 2.8 + Math.min(1.2, k * 0.25), duration: 0.55 });
                const sortedNow = tubes.map((x, i) => (i === to ? after : i === from ? pa.slice(0, pa.length - n) : x.map(u => u.c)))
                    .filter(x => x.length === CAP && x.every(q => q === x[0])).length;
                const all = sortedNow === level.nColors;
                if (!all) {
                    if (sortedNow === level.nColors - 1) popText('ONE MORE!', { y: vp.h * 0.24, size: 38, tone: 'gold' });
                    else popText(k >= 2 ? `${praise(k)} ×${k}` : `${c.name}!`, { y: vp.h * 0.24, size: 30 + Math.min(14, k * 4), tone: 'cyan', duration: 0.9 });
                }
                if (k >= 4) shake('soft');
                if (all) later(finishLevel, 450);
            } else {
                streak.current = 0;
            }
        }, 280 + 420 + 260);
    };

    const tap = (i) => {
        if (busy.current || won || howOpen || paused) return;
        if (sel === null) {
            const p = tubes[i].map(u => u.c);
            if (!p.length || (p.length === CAP && isDone(p))) { setShakeI(i); later(() => setShakeI(null), 300); return; }
            setSel(i);
            playSound('pop', { haptic: true, shakeScreen: false });
            return;
        }
        if (sel === i) { setSel(null); return; }
        doPour(sel, i);
    };

    // stable across renders so memoised glasses don't all re-render on every pour
    const tapRef = useRef(null);
    useEffect(() => { tapRef.current = tap; });
    const onTapIdx = useCallback((i) => tapRef.current?.(i), []);
    const setGlassRef = useCallback((i, el) => { glassRefs.current[i] = el; }, []);

    const undo = () => {
        if (busy.current || !history.length || won || paused || howOpen) return;
        setTubes(history[history.length - 1]);
        setHistory(hh => hh.slice(0, -1));
        setSel(null);
        setHint(null);
        streak.current = 0;
        playSound('tap', { shakeScreen: false });
    };
    const addGlass = () => {
        if (busy.current || extraUsed || won || paused || howOpen) return;
        setExtraUsed(true);
        hintCacheRef.current = null;
        setTubes(t => [...t, []]);
        playSound('boost', { shakeScreen: false });
        popText('+1 Glass', { y: vp.h * 0.24, size: 30, tone: 'green', duration: 0.8 });
    };
    const showHint = () => {
        if (busy.current || won || paused || howOpen) return;
        const p = plain(tubes);
        if (hint && canPour(p[hint[0]], p[hint[1]])) {
            playSound('coin', { shakeScreen: false });
            return;
        }
        const k = exactKey(p);
        const cached = hintCacheRef.current?.get(k);
        if (cached && cached[0] < p.length && cached[1] < p.length && canPour(p[cached[0]], p[cached[1]])) {
            setHint(cached);
            setSel(null);
            playSound('coin', { shakeScreen: false });
            return;
        }
        const useful = listUsefulMoves(p);
        if (!useful.length || isStuckState(p)) {
            popText(extraUsed ? 'Try Undo ↩' : 'Try +1 Glass!', { y: vp.h * 0.24, size: 28, tone: 'pink', duration: 1.1 });
            return;
        }
        const { path, timedOut } = solveWithStatus(p, 60000);
        if (path && path.length) {
            hintCacheRef.current = buildHintMap(p, path);
            setHint(path[0]);
            setSel(null);
            playSound('coin', { shakeScreen: false });
        } else if (!timedOut) {
            popText(extraUsed ? 'Try Undo ↩' : 'Try +1 Glass!', { y: vp.h * 0.24, size: 28, tone: 'pink', duration: 1.1 });
        } else {
            setHint(useful[0].move);
            setSel(null);
            playSound('coin', { shakeScreen: false });
        }
    };

    // no legal move left (including reversible 2-cycles)? nudge (never a game over)
    const stuck = useMemo(() => {
        if (won || pour) return false;
        return isStuckState(plain(tubes));
    }, [tubes, won, pour]);

    const sortedCount = useMemo(
        () => plain(tubes).filter(t => t.length === CAP && isDone(t)).length,
        [tubes]
    );

    const closeHow = () => { setHowOpen(false); try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* ignore */ } };
    const nextNew = colorsFor(lv + 1) > colorsFor(lv);

    const rowsOf = [];
    for (let r = 0; r < rows; r++) rowsOf.push(tubes.map((t, i) => i).slice(r * perRow, r * perRow + perRow));

    return (
        <div className="fixed inset-0 flex flex-col text-white select-none overflow-hidden">
            <style>{`
                @keyframes cp-glow { 0%,100% { opacity: .45; } 50% { opacity: 1; } }
                .cp-glow { animation: cp-glow 1.6s ease-in-out infinite; }
                @keyframes cp-bubble { 0% { transform: translateY(0); opacity: 0; } 20% { opacity: .9; } 100% { transform: translateY(-90px); opacity: 0; } }
                .cp-bubble { animation: cp-bubble 2.2s ease-in infinite; }
                @keyframes cp-stream { 0% { transform: scaleY(0); } 100% { transform: scaleY(1); } }
                .cp-stream { transform-origin: 50% 0; animation: cp-stream .14s ease-out forwards; }
            `}</style>
            <Backdrop />

            {/* header */}
            <header className="flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)]">
                <button onClick={() => navigate('/')} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Back"><ArrowLeft size={20} /></button>
                <div className="flex-1 min-w-0">
                    <div className="font-display font-extrabold text-lg leading-none bg-gradient-to-r from-cyan-200 via-white to-pink-200 bg-clip-text text-transparent">Color Pour</div>
                    <div className="mt-1 text-xs font-semibold text-cyan-100/80">Sort the colours · relax, no timer</div>
                </div>
                <button onClick={() => setPaused(true)} disabled={won} className="px-3 py-1.5 rounded-2xl bg-white/10 border border-white/20 text-center leading-none disabled:opacity-40" aria-label="Level info and pause">
                    <div className="text-[9px] font-black tracking-widest text-cyan-100/80">LEVEL</div>
                    <div className="font-display text-xl font-black">{lv}</div>
                </button>
                <button onClick={() => setHowOpen(true)} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="How to play"><CircleHelp size={20} /></button>
                <button onClick={() => setPaused(p => !p)} disabled={won} className="p-2.5 rounded-xl bg-white/10 border border-white/15 disabled:opacity-35" aria-label={paused ? 'Resume' : 'Pause'}>
                    {paused ? <Play size={20} /> : <Pause size={20} />}
                </button>
            </header>

            {/* glasses */}
            <div className="flex-1 flex flex-col items-center justify-center gap-10 px-4">
                {rowsOf.map((row, ri) => (
                    <div key={ri} className="flex items-end justify-center" style={{ gap: gapX }}>
                        {row.map(i => {
                            const p = tubes[i].map(u => u.c);
                            const done = p.length === CAP && isDone(p);
                            const isHint = hint && (hint[0] === i || hint[1] === i);
                            return (
                                <Glass key={i} i={i} tube={tubes[i]} w={w} h={h} selected={sel === i} done={done} hint={!!isHint} shaking={shakeI === i}
                                    hidden={!!(pour && pour.from === i)} onTapIdx={onTapIdx} setRef={setGlassRef} />
                            );
                        })}
                    </div>
                ))}
            </div>

            {/* the pouring glass flies over the others */}
            {pour && (() => {
                const tube = tubes[pour.from];
                const C = COLORS[pour.color];
                return (
                    <>
                        {pour.stream && (
                            <span className="cp-stream fixed pointer-events-none rounded-full" style={{ willChange: 'transform', zIndex: 60, left: pour.tx - 3.5, top: pour.ty - h * 0.12, width: 7, height: h * 0.12 + h * 0.75,
                                background: `linear-gradient(90deg, ${C.dark}, ${C.light} 50%, ${C.dark})` }} />
                        )}
                        <motion.div className="fixed pointer-events-none" style={{ zIndex: 61, left: pour.sx, top: pour.sy + 18, width: w, height: h, willChange: 'transform' }}
                            initial={{ x: 0, y: -18, rotate: 0 }}
                            animate={pour.back ? { x: 0, y: 0, rotate: 0 } : { x: pour.dx, y: pour.dy, rotate: pour.rot }}
                            transition={{ duration: pour.back ? 0.24 : 0.27, ease: [0.3, 0.8, 0.3, 1] }}>
                            <div className="relative" style={{ width: w, height: h }}>
                                <GlassBody tube={tube} w={w} h={h} segH={(h * 0.8) / CAP} done={false} hint={false} />
                            </div>
                        </motion.div>
                    </>
                );
            })()}

            {/* status + helpers */}
            <div className="px-4 pb-[max(env(safe-area-inset-bottom),14px)]">
                <div className="text-center text-[13px] font-bold h-6 text-cyan-100/90">
                    {stuck ? (extraUsed ? 'No pours left — try Undo or Restart 💧' : 'No pours left — try Undo or +1 Glass 💧') : sel !== null ? 'Now tap a glass to pour into' : 'Tap a glass to pick it up'}
                </div>
                <div className="mt-2 flex justify-center gap-3">
                    {[
                        { k: 'undo', icon: <Undo2 size={22} />, label: 'Undo', on: undo, off: !history.length },
                        { k: 'restart', icon: <RotateCcw size={22} />, label: 'Restart', on: () => startLevel(lv), off: !history.length },
                        { k: 'glass', icon: <Plus size={22} />, label: extraUsed ? 'Used' : '+1 Glass', on: addGlass, off: extraUsed },
                        { k: 'hint', icon: <Lightbulb size={22} />, label: 'Hint', on: showHint, off: false },
                    ].map(b => (
                        <button key={b.k} onClick={b.on} disabled={b.off}
                            className="w-[72px] min-h-[64px] rounded-2xl flex flex-col items-center justify-center gap-1 font-bold text-[11px] border border-white/20 disabled:opacity-40 active:scale-95 transition-transform"
                            style={{ background: b.k === 'hint' ? 'linear-gradient(180deg,#fde68a55,#f59e0b33)' : b.k === 'glass' ? 'linear-gradient(180deg,#86efac44,#22c55e2a)' : 'rgba(255,255,255,0.09)' }}>
                            {b.icon}{b.label}
                        </button>
                    ))}
                </div>
                <div className="mt-2 text-center text-[11px] text-cyan-100/60">Moves {moves} · Every level can be solved</div>
            </div>

            {/* pause / restart / level info */}
            <AnimatePresence>
                {paused && !won && !howOpen && (
                    <motion.div className="fixed inset-0 z-[85] grid place-items-center bg-[#04101f]/80 px-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setPaused(false)}>
                        <motion.div initial={{ scale: 0.85, y: 24 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9, opacity: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 20 }} onClick={e => e.stopPropagation()}
                            className="w-full max-w-xs rounded-[26px] p-[2px] bg-gradient-to-b from-cyan-200 via-sky-400 to-pink-400 shadow-2xl">
                            <div className="rounded-[24px] bg-gradient-to-b from-[#0f4c6e] to-[#081a33] px-5 py-5 text-center">
                                <div className="text-[11px] font-black tracking-[0.35em] text-cyan-200/80">PAUSED</div>
                                <div className="mt-1 font-display font-extrabold text-2xl">Level {lv}</div>
                                <div className="mt-3 grid grid-cols-2 gap-2">
                                    {[
                                        ['COLOURS', level.nColors],
                                        ['SORTED', `${sortedCount}/${level.nColors}`],
                                        ['MOVES', moves],
                                        ['SOLVER PAR', level.par],
                                    ].map(([k, v]) => (
                                        <div key={k} className="rounded-xl bg-black/30 border border-white/10 py-1.5">
                                            <div className="text-[10px] font-black tracking-[0.16em] text-cyan-100/55">{k}</div>
                                            <div className="font-mono text-base font-black text-cyan-100">{v}</div>
                                        </div>
                                    ))}
                                </div>
                                <div className="mt-2.5 rounded-xl px-3 py-1.5 bg-white/10 border border-white/15 text-[12px] font-bold text-cyan-100/90">
                                    {extraUsed ? 'Extra glass used this level' : 'Free +1 glass available'}
                                </div>
                                <button onClick={() => setPaused(false)} className="mt-4 w-full min-h-[50px] rounded-2xl font-display text-lg font-black text-[#062033] bg-gradient-to-b from-cyan-200 to-sky-400 shadow-[0_4px_0_#0369a1] flex items-center justify-center gap-2"><Play size={18} className="fill-current" /> Resume</button>
                                <div className="mt-2.5 flex gap-2">
                                    <button onClick={() => startLevel(lv)} className="flex-1 min-h-[44px] rounded-xl bg-white/10 border border-white/15 text-sm font-bold flex items-center justify-center gap-1.5"><RotateCcw size={15} /> Restart</button>
                                    <button onClick={() => navigate('/')} className="flex-1 min-h-[44px] rounded-xl bg-white/10 border border-white/15 text-sm font-bold flex items-center justify-center gap-1.5"><House size={15} /> Home</button>
                                </div>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* how to play */}
            <AnimatePresence>
                {howOpen && (
                    <motion.div className="fixed inset-0 z-[90] grid place-items-center bg-[#04101f]/80 px-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={closeHow}>
                        <motion.div initial={{ scale: 0.85, y: 24 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 20 }} onClick={e => e.stopPropagation()}
                            className="w-full max-w-xs rounded-[26px] p-[2px] bg-gradient-to-b from-cyan-200 via-sky-400 to-pink-400 shadow-2xl">
                            <div className="rounded-[24px] bg-gradient-to-b from-[#0f4c6e] to-[#081a33] px-5 py-5">
                                <div className="text-[11px] font-black tracking-[0.35em] text-cyan-200/80 text-center">HOW TO PLAY</div>
                                <div className="mt-1 font-display font-extrabold text-2xl text-center">Color Pour</div>
                                {[['👆', 'Tap a glass, then tap another to pour the top colour into it.'],
                                    ['🎨', 'You can pour onto the same colour or into an empty glass.'],
                                    ['🍾', 'Fill every glass with one colour. Undo, hints and +1 glass are free — relax!']].map(([ic, t]) => (
                                    <div key={t} className="mt-3 flex items-start gap-3">
                                        <span className="shrink-0 w-8 h-8 rounded-xl grid place-items-center bg-white/10 border border-white/15">{ic}</span>
                                        <span className="text-[13px] leading-snug text-slate-200 pt-1">{t}</span>
                                    </div>
                                ))}
                                <button onClick={closeHow} className="mt-5 w-full min-h-[50px] rounded-2xl font-display text-lg font-black text-[#062033] bg-gradient-to-b from-cyan-200 to-sky-400 shadow-[0_4px_0_#0369a1] flex items-center justify-center gap-2"><Play size={18} className="fill-current" /> Play</button>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* level complete */}
            <AnimatePresence>
                {won && (
                    <motion.div className="fixed inset-0 z-[80] grid place-items-end sm:place-items-center px-4 pb-[max(env(safe-area-inset-bottom),18px)] bg-[#04101f]/55" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                        <motion.div initial={{ y: 80, scale: 0.9 }} animate={{ y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 18, delay: 0.35 }}
                            className="w-full max-w-sm rounded-[26px] p-[2px] bg-gradient-to-b from-cyan-200 via-sky-400 to-pink-400 shadow-2xl">
                            <div className="rounded-[24px] bg-gradient-to-b from-[#0f4c6e] to-[#081a33] px-5 pt-4 pb-5 text-center">
                                <div className="text-[11px] font-black tracking-[0.35em] text-cyan-200/80">LEVEL {lv} COMPLETE</div>
                                <div className="mt-1 font-display font-extrabold text-3xl bg-gradient-to-b from-white to-cyan-200 bg-clip-text text-transparent">All sorted! 🎉</div>
                                <div className="mt-3 flex justify-center gap-1.5">
                                    {plain(tubes).filter(t => t.length === CAP).map((t, i) => (
                                        <motion.span key={i} className="w-3.5 h-9 rounded-b-full rounded-t-sm" style={{ background: COLORS[t[0]].base, boxShadow: 'inset 2px 0 0 rgba(255,255,255,.5)' }}
                                            initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.5 + i * 0.06, type: 'spring', stiffness: 400, damping: 14 }} />
                                    ))}
                                </div>
                                <div className="mt-3 text-[13px] font-bold text-cyan-100">{moves} pours{level.par ? ` · solver did it in ${level.par}` : ''}</div>
                                <div className="mt-2 mx-auto max-w-[270px] rounded-xl px-3 py-1.5 bg-white/10 border border-white/15 text-[12px] font-bold text-amber-100">
                                    🎯 {nextNew ? `Level ${lv + 1} adds a new colour!` : `Next up: level ${lv + 1}`}
                                </div>
                                <div className="mt-4 flex gap-2">
                                    <button onClick={() => navigate('/')} className="flex-1 min-h-[52px] rounded-2xl font-black bg-white/10 border border-white/15">Home</button>
                                    <button onClick={() => startLevel(lv + 1)} className="flex-[1.8] min-h-[52px] rounded-2xl font-display text-xl font-black text-[#062033] bg-gradient-to-b from-cyan-200 to-sky-400 shadow-[0_4px_0_#0369a1] flex items-center justify-center gap-1.5 active:translate-y-[2px]">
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
