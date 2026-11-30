import { useState, useEffect, useRef, useCallback, memo } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Pause, Play, RotateCcw, House, Crown, HelpCircle, Flag, Shovel, Radar, Bomb, Timer, ChevronRight } from 'lucide-react';
import { playSound } from '../utils/audio';
import { reportGame } from '../utils/rewards';

// ── Mine Sweep: classic deduction minefield, night-radar theme ──
// Twist: SONAR. Opening tiles charges a sonar; a charge scans a 3×3 area and safely flags the
// mines inside (opening the rest). Entirely optional: a run without sonar earns a "Pure sweep".
const DIFFS = {
    easy: { key: 'easy', label: 'Easy', cols: 9, rows: 9, mines: 10, bonus: 12 },
    medium: { key: 'medium', label: 'Medium', cols: 12, rows: 16, mines: 30, bonus: 28 },
    hard: { key: 'hard', label: 'Hard', cols: 14, rows: 20, mines: 55, bonus: 48 },
};
const ORDER = ['easy', 'medium', 'hard'];
const BEST_KEY = 'sv_minesweep_best';
const DIFF_KEY = 'sv_minesweep_diff';
const SEEN_KEY = 'sv_seen_minesweep';
const LONG_MS = 340;
const SONAR_MAX = 2;
const NUM = ['', '#6cb4ff', '#5ee28a', '#ff7a7a', '#c99bff', '#ffb35c', '#4fe3e8', '#ff8fc8', '#e6ebf5'];

const readJSON = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v ?? d; } catch { return d; } };
const writeJSON = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked */ } };
const seen = () => { try { return localStorage.getItem(SEEN_KEY) === '1'; } catch { return true; } };
const markSeen = () => { try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* storage blocked */ } };
const readDiff = () => { try { const d = localStorage.getItem(DIFF_KEY); return DIFFS[d] ? d : 'easy'; } catch { return 'easy'; } };
const fmt = (ms) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const fmtFine = (ms) => { const t = Math.floor(ms / 100); const s = Math.floor(t / 10); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}.${t % 10}`; };

/* @logic-start (pure board logic; also exercised by a node test) */
// st codes: 0 hidden · 1 open · 2 flag · 3 sonar flag (certain) · 4 mine shown · 5 exploded · 6 wrong flag
function buildNeighbors(cols, rows) {
    const out = [];
    for (let i = 0; i < cols * rows; i++) {
        const r = Math.floor(i / cols), c = i % cols, list = [];
        for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
                if (!dr && !dc) continue;
                const rr = r + dr, cc = c + dc;
                if (rr >= 0 && rr < rows && cc >= 0 && cc < cols) list.push(rr * cols + cc);
            }
        }
        out.push(list);
    }
    return out;
}
function makeBoard(d) {
    const n = d.cols * d.rows;
    return { cols: d.cols, rows: d.rows, mines: d.mines, nb: buildNeighbors(d.cols, d.rows), mine: null, adj: null, st: new Uint8Array(n), delay: new Uint16Array(n), opened: 0, flags: 0 };
}
// Lays mines after the first dig: the dug tile and all its neighbours stay clear, so it opens an area.
function layMines(b, safeIdx, rng = Math.random) {
    const n = b.cols * b.rows;
    const keep = new Set([safeIdx, ...b.nb[safeIdx]]);
    let pool = [];
    for (let i = 0; i < n; i++) if (!keep.has(i)) pool.push(i);
    if (pool.length < b.mines) { pool = []; for (let i = 0; i < n; i++) if (i !== safeIdx) pool.push(i); }
    for (let k = 0; k < b.mines; k++) {
        const j = k + Math.floor(rng() * (pool.length - k));
        const t = pool[k]; pool[k] = pool[j]; pool[j] = t;
    }
    const mine = new Uint8Array(n), adj = new Uint8Array(n);
    for (let k = 0; k < b.mines; k++) mine[pool[k]] = 1;
    for (let i = 0; i < n; i++) { let a = 0; for (const j of b.nb[i]) a += mine[j]; adj[i] = a; }
    return { ...b, mine, adj };
}
// Opens the start tiles and floods through zeros (BFS). Delay grows per ring for the cascade.
function openCells(b, starts, step = 22) {
    const st = b.st.slice(), delay = b.delay.slice();
    let count = 0, hit = -1;
    const q = [];
    for (const s of starts) {
        if (st[s] !== 0) continue;
        if (b.mine[s]) { if (hit < 0) hit = s; continue; }
        st[s] = 1; delay[s] = 0; q.push(s, 0); count += 1;
    }
    for (let h = 0; h < q.length; h += 2) {
        const i = q[h], ring = q[h + 1];
        if (b.adj[i] !== 0) continue;
        for (const j of b.nb[i]) {
            if (st[j] !== 0 || b.mine[j]) continue;
            st[j] = 1; delay[j] = Math.min(720, (ring + 1) * step); q.push(j, ring + 1); count += 1;
        }
    }
    return { board: { ...b, st, delay, opened: b.opened + count }, count, hit };
}
function toggleFlag(b, i) {
    if (b.st[i] !== 0 && b.st[i] !== 2) return b;
    const st = b.st.slice();
    const on = st[i] === 0;
    st[i] = on ? 2 : 0;
    return { ...b, st, flags: b.flags + (on ? 1 : -1) };
}
// Chord: a number with exactly that many flags around it opens its other neighbours.
function chordTargets(b, i) {
    if (b.st[i] !== 1 || !b.adj[i]) return null;
    let flags = 0; const hidden = [];
    for (const j of b.nb[i]) { if (b.st[j] === 2 || b.st[j] === 3) flags += 1; else if (b.st[j] === 0) hidden.push(j); }
    return { ok: flags === b.adj[i], hidden };
}
// Sonar: 3×3 scan; mines become certain flags, safe tiles open.
function sonarScan(b, i) {
    const area = [i, ...b.nb[i]];
    const st = b.st.slice();
    let flags = b.flags, found = 0;
    const safe = [];
    for (const j of area) {
        if (b.mine[j]) {
            if (st[j] === 0) { st[j] = 3; flags += 1; found += 1; } else if (st[j] === 2) { st[j] = 3; found += 1; }
        } else if (st[j] === 0 || st[j] === 2) {
            if (st[j] === 2) flags -= 1;
            st[j] = 0; safe.push(j);
        }
    }
    const res = openCells({ ...b, st, flags }, safe);
    return { board: res.board, found, opened: res.count };
}
const isWon = (b) => !!b.mine && b.opened === b.cols * b.rows - b.mines;
/* @logic-end */

// ── art ─────────────────────────────────────────────────────────
const MINE = (
    <svg viewBox="0 0 32 32" className="w-[78%] h-[78%]" aria-hidden>
        <g stroke="#0b0f1a" strokeWidth="3.2" strokeLinecap="round">
            <path d="M16 3v26M3 16h26M6.8 6.8l18.4 18.4M25.2 6.8 6.8 25.2" />
        </g>
        <circle cx="16" cy="16" r="9" fill="#141a2b" />
        <circle cx="16" cy="16" r="9" fill="none" stroke="#3a4560" strokeWidth="1.2" />
        <ellipse cx="12.6" cy="12.4" rx="3.2" ry="2.3" fill="#9fb2d9" opacity=".75" />
        <circle cx="19.5" cy="19.8" r="1.4" fill="#ff5a4f" />
    </svg>
);
const flagSvg = (pole, cloth, hi) => (
    <svg viewBox="0 0 32 32" className="w-[70%] h-[70%]" aria-hidden>
        <ellipse cx="15" cy="27.5" rx="8" ry="2.2" fill="rgba(0,0,0,.35)" />
        <rect x="9" y="5" width="2.6" height="22" rx="1.3" fill={pole} />
        <path d="M11.4 5.5 25 10.6 11.4 16.2Z" fill={cloth} />
        <path d="M11.4 5.5 25 10.6 18 11.2 11.4 9.4Z" fill={hi} opacity=".55" />
    </svg>
);
const FLAG = flagSvg('#e8edf7', '#ff4d5e', '#ffc2c8');
const FLAG_SONAR = flagSvg('#d9fffb', '#2de0c8', '#c8fff7');

const Cell = memo(function Cell({ st, n, delay, odd, size }) {
    const radius = Math.max(4, Math.round(size * 0.2));
    const d = delay ? { animationDelay: `${delay}ms` } : undefined;
    if (st === 0 || st === 2 || st === 3 || st === 6) {
        return (
            <div className="relative" style={{ width: size, height: size }}>
                <div key="cover" className={`ms-cover ${odd ? 'ms-cover-b' : ''} ${st === 3 ? 'ms-cover-s' : ''}`} style={{ borderRadius: radius }} />
                {st >= 2 && <div key={`f${st === 3 ? 's' : 'n'}`} className="ms-flag absolute inset-0 grid place-items-center">{st === 3 ? FLAG_SONAR : FLAG}</div>}
                {st === 6 && <div className="ms-face absolute inset-0 grid place-items-center font-black text-[#ff5a5a]" style={{ fontSize: size * 0.8, ...d }}>✕</div>}
            </div>
        );
    }
    return (
        <div className="relative" style={{ width: size, height: size }}>
            <div key="face" className={`ms-face ms-open ${odd ? 'ms-open-b' : ''} ${st === 5 ? 'ms-hit' : ''} grid place-items-center`} style={{ borderRadius: radius, ...d }}>
                {st === 1 && n > 0 && <span className="font-display font-black leading-none" style={{ color: NUM[n], fontSize: Math.max(11, size * 0.62), textShadow: `0 0 8px ${NUM[n]}55, 0 1px 0 rgba(0,0,0,.6)` }}>{n}</span>}
                {(st === 4 || st === 5) && MINE}
            </div>
            <div key="ghost" className={`ms-cover ms-ghost ${odd ? 'ms-cover-b' : ''}`} style={{ borderRadius: radius, ...d }} />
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
        for (let i = parts.length - 1; i >= 0; i--) {
            const p = parts[i];
            p.life -= dt;
            if (p.life <= 0) { parts.splice(i, 1); continue; }
            p.x += p.vx * dt; p.y += p.vy * dt; p.vy += p.g * dt; p.vx *= Math.pow(0.97, dt * 60);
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
        resize(w, h) {
            dpr = Math.min(2, window.devicePixelRatio || 1);
            cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
            cv.style.width = `${w}px`; cv.style.height = `${h}px`;
        },
        burst(x, y, color, n, power = 1, g = 380) {
            for (let i = 0; i < n; i++) {
                const a = Math.random() * Math.PI * 2, s = (50 + Math.random() * 170) * power, life = 0.4 + Math.random() * 0.45;
                const col = Array.isArray(color) ? color[i % color.length] : color;
                parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 90 * power, life, max: life, color: col, s: 2 + Math.random() * 3, g });
            }
            if (parts.length > 320) parts.splice(0, parts.length - 320);
            if (!raf) raf = requestAnimationFrame(frame);
        },
        destroy() { cancelAnimationFrame(raf); parts = []; },
    };
}

// pausable stopwatch (kept in a ref; HUD reads it on its own timer)
const clockMs = (c) => c.acc + (c.running ? performance.now() - c.start : 0);
const clockRun = (c) => { if (!c.running) { c.start = performance.now(); c.running = true; } };
const clockStop = (c) => { if (c.running) { c.acc += performance.now() - c.start; c.running = false; } };

function ClockText({ getMs }) {
    const [s, setS] = useState(0);
    useEffect(() => {
        const id = setInterval(() => setS(Math.floor(getMs() / 1000)), 200);
        return () => clearInterval(id);
    }, [getMs]);
    return <>{fmt(s * 1000)}</>;
}

const viewport = () => (typeof window === 'undefined' ? { w: 375, h: 812 } : { w: window.innerWidth, h: window.innerHeight });
const CTA = 'rounded-2xl font-display text-lg font-black text-[#032a26] bg-gradient-to-b from-[#a6fff0] to-[#22c7b0] shadow-[0_4px_0_#0b7a6b] active:translate-y-[2px] active:shadow-[0_2px_0_#0b7a6b] flex items-center justify-center gap-1.5';
const PANEL = 'bg-[linear-gradient(180deg,rgba(30,44,78,.97),rgba(10,16,32,.97))]';

function Modal({ open, children, z = 80 }) {
    return (
        <AnimatePresence>
            {open && (
                <motion.div key="m" className="fixed inset-0 grid place-items-center px-6 bg-[#03060f]/75" style={{ zIndex: z }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, pointerEvents: 'none' }}>
                    <motion.div initial={{ scale: 0.82, y: 22 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9, opacity: 0 }} transition={{ type: 'spring', stiffness: 280, damping: 19 }}
                        className="w-full max-w-[330px] rounded-[26px] p-[2px] shadow-2xl" style={{ background: 'linear-gradient(170deg,#a6fff0,#3d5a99 50%,#ff6b7a)' }}>
                        <div className={`relative overflow-hidden rounded-[24px] px-5 py-5 ${PANEL}`}>
                            <div className="pointer-events-none absolute -top-20 left-1/2 h-44 w-72 -translate-x-1/2 rounded-full" style={{ background: 'radial-gradient(closest-side, rgba(45,224,200,0.22), transparent)' }} />
                            <div className="relative">{children}</div>
                        </div>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
}

export default function MineSweep() {
    const navigate = useNavigate();
    const [diff, setDiff] = useState(readDiff);
    const [board, setBoard] = useState(() => makeBoard(DIFFS[readDiff()]));
    const [phase, setPhase] = useState('menu'); // menu | ready | playing | paused | won | lost
    const [mode, setMode] = useState('dig');
    const [sonar, setSonar] = useState({ charges: 0, meter: 0, used: 0 });
    const [armed, setArmed] = useState(false);
    const [pressed, setPressed] = useState(null);
    const [flash, setFlash] = useState(null);
    const [pings, setPings] = useState([]);
    const [toast, setToast] = useState(null);
    const [bests, setBests] = useState(() => readJSON(BEST_KEY, {}));
    const [end, setEnd] = useState(null);
    const [howto, setHowto] = useState(() => !seen());
    const [vp, setVp] = useState(viewport);

    const boardRef = useRef(board);
    const phaseRef = useRef('menu');
    const modeRef = useRef('dig');
    const sonarRef = useRef(sonar);
    const armedRef = useRef(false);
    const diffRef = useRef(diff);
    const clock = useRef({ start: 0, acc: 0, running: false });
    const press = useRef(null);
    const reported = useRef(false);
    const gridRef = useRef(null);
    const sparkCv = useRef(null);
    const sparks = useRef(null);
    const timers = useRef([]);
    const uid = useRef(1);

    const go = useCallback((p) => { phaseRef.current = p; setPhase(p); }, []);
    const commit = useCallback((b) => { boardRef.current = b; setBoard(b); }, []);
    const setSon = useCallback((s) => { sonarRef.current = s; setSonar(s); }, []);
    const arm = useCallback((v) => { armedRef.current = v; setArmed(v); }, []);
    const later = useCallback((fn, ms) => { timers.current.push(setTimeout(fn, ms)); }, []);
    const getMs = useCallback(() => clockMs(clock.current), []);

    const D = DIFFS[diff];
    // pinch-free sizing: the whole field always fits the screen
    const PAD = 5;
    const pitch = Math.max(18, Math.floor(Math.min((vp.w - 22 - PAD * 2) / D.cols, (vp.h - 292) / D.rows, 46)));
    const gap = pitch >= 32 ? 3 : 2;
    const cell = pitch - gap;
    const fieldW = D.cols * pitch - gap;
    const fieldH = D.rows * pitch - gap;

    useEffect(() => {
        const onResize = () => setVp(viewport());
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, []);
    useEffect(() => {
        sparks.current = makeSparks(sparkCv.current);
        const list = timers.current;
        return () => { sparks.current?.destroy(); list.forEach(clearTimeout); };
    }, []);
    useEffect(() => { sparks.current?.resize(fieldW + PAD * 2, fieldH + PAD * 2); }, [fieldW, fieldH]);

    const centerOf = useCallback((i) => {
        const b = boardRef.current;
        return [PAD + (i % b.cols) * pitch + cell / 2, PAD + Math.floor(i / b.cols) * pitch + cell / 2];
    }, [pitch, cell]);

    const showToast = useCallback((text) => {
        uid.current += 1;
        const id = uid.current;
        setToast({ id, text });
        later(() => setToast((t) => (t && t.id === id ? null : t)), 1500);
    }, [later]);

    const newGame = useCallback((key = diffRef.current) => {
        timers.current.forEach(clearTimeout);
        timers.current = [];
        diffRef.current = key;
        setDiff(key);
        try { localStorage.setItem(DIFF_KEY, key); } catch { /* storage blocked */ }
        commit(makeBoard(DIFFS[key]));
        clock.current = { start: 0, acc: 0, running: false };
        setSon({ charges: 0, meter: 0, used: 0 });
        arm(false);
        setPressed(null); setFlash(null); setPings([]); setEnd(null);
        reported.current = false;
        go('ready');
        playSound('turn', { haptic: false });
    }, [commit, setSon, arm, go]);

    // ── endings ──
    const lose = useCallback((b, hit) => {
        clockStop(clock.current);
        go('lost');
        arm(false);
        const st = b.st.slice(), delay = b.delay.slice();
        const hr = Math.floor(hit / b.cols), hc = hit % b.cols;
        const rest = [];
        for (let i = 0; i < st.length; i++) {
            if (i === hit) { st[i] = 5; delay[i] = 0; continue; }
            if (b.mine[i] && st[i] === 0) rest.push(i);
            else if (!b.mine[i] && st[i] === 2) { st[i] = 6; delay[i] = 300; }
        }
        rest.sort((a, z) => Math.hypot(Math.floor(a / b.cols) - hr, (a % b.cols) - hc) - Math.hypot(Math.floor(z / b.cols) - hr, (z % b.cols) - hc));
        const stepMs = Math.min(70, 1500 / Math.max(1, rest.length));
        rest.forEach((i, k) => { st[i] = 4; delay[i] = Math.round(220 + k * stepMs); });
        commit({ ...b, st, delay });
        const [x, y] = centerOf(hit);
        sparks.current?.burst(x, y, ['#ffb347', '#ff5a4f', '#fff1c1'], 34, 1.5);
        uid.current += 1;
        setPings((p) => [...p, { id: uid.current, i: hit, kind: 'boom' }]);
        playSound('explode');
        const safe = b.cols * b.rows - b.mines;
        const progress = Math.round((b.opened / safe) * 100);
        if (!reported.current) { reported.current = true; reportGame('lose', { bonus: Math.round(progress / 10) }); }
        const total = 220 + rest.length * stepMs + 650;
        later(() => {
            playSound('lose', { shakeScreen: false });
            setEnd({ win: false, ms: clockMs(clock.current), progress });
        }, total);
    }, [go, arm, commit, centerOf, later]);

    const win = useCallback((b) => {
        clockStop(clock.current);
        go('won');
        arm(false);
        const st = b.st.slice();
        let flags = b.flags;
        for (let i = 0; i < st.length; i++) if (b.mine[i] && st[i] === 0) { st[i] = 2; flags += 1; }
        commit({ ...b, st, flags });
        const ms = clockMs(clock.current);
        const key = diffRef.current;
        const prev = readJSON(BEST_KEY, {});
        const newBest = !prev[key] || ms < prev[key];
        if (newBest) { const nb = { ...prev, [key]: Math.round(ms) }; writeJSON(BEST_KEY, nb); setBests(nb); }
        const pure = sonarRef.current.used === 0;
        if (!reported.current) {
            reported.current = true;
            reportGame(newBest ? 'best' : 'win', { bonus: DIFFS[key].bonus + (pure ? 10 : 0) });
        }
        playSound('win');
        const w = boardRef.current.cols * pitch, h = boardRef.current.rows * pitch;
        const cols = ['#a6fff0', '#ffe27a', '#ff8fc8', '#6cb4ff', '#5ee28a'];
        [[0.25, 0.3], [0.75, 0.3], [0.5, 0.6]].forEach(([fx, fy], k) => later(() => sparks.current?.burst(w * fx, h * fy, cols, 30, 1.4), k * 180));
        later(() => setEnd({ win: true, ms, newBest, pure, prevBest: prev[key] || 0 }), 1100);
    }, [go, arm, commit, later, pitch]);

    // ── actions ──
    const addMeter = useCallback((count) => {
        const b = boardRef.current;
        const need = Math.max(12, Math.round((b.cols * b.rows - b.mines) * 0.3));
        const s = sonarRef.current;
        let meter = s.meter + count, charges = s.charges, got = false;
        while (meter >= need && charges < SONAR_MAX) { meter -= need; charges += 1; got = true; }
        if (charges >= SONAR_MAX) meter = Math.min(meter, need);
        setSon({ ...s, meter, charges });
        if (got) { showToast('Sonar charged'); playSound('coin', { shakeScreen: false }); }
    }, [setSon, showToast]);

    const dig = useCallback((i) => {
        let b = boardRef.current;
        let first = false;
        if (!b.mine) {
            if (b.st[i] !== 0) return;
            b = layMines(b, i);
            first = true;
            clockRun(clock.current);
            go('playing');
        }
        if (b.st[i] === 2 || b.st[i] === 3) { playSound('tick', { shakeScreen: false }); return; }
        let res;
        if (b.st[i] === 1) {
            const ch = chordTargets(b, i);
            if (!ch || !ch.hidden.length) return;
            if (!ch.ok) {
                uid.current += 1;
                setFlash({ id: uid.current, cells: ch.hidden });
                playSound('tick', { shakeScreen: false });
                return;
            }
            res = openCells(b, ch.hidden);
            if (res.hit < 0) playSound(res.count >= 8 ? 'clear' : 'draw', { shakeScreen: false });
        } else {
            res = openCells(b, [i]);
            if (res.hit < 0) playSound(res.count >= 10 ? 'clear' : 'pop', { shakeScreen: false, haptic: res.count < 10 ? false : true });
        }
        commit(res.board);
        if (res.hit >= 0) { lose(res.board, res.hit); return; }
        if (isWon(res.board)) { win(res.board); return; }
        if (!first) addMeter(res.count);
    }, [commit, go, lose, win, addMeter]);

    const flag = useCallback((i) => {
        const b = boardRef.current;
        if (b.st[i] === 1) { dig(i); return; } // tapping a number in flag mode still chords
        if (b.st[i] === 3) return;
        const nb = toggleFlag(b, i);
        if (nb === b) return;
        commit(nb);
        playSound(nb.st[i] === 2 ? 'mark' : 'move', { shakeScreen: false });
    }, [commit, dig]);

    const scan = useCallback((i) => {
        const b = boardRef.current;
        const s = sonarRef.current;
        if (!b.mine || s.charges <= 0) return;
        const res = sonarScan(b, i);
        commit(res.board);
        setSon({ ...s, charges: s.charges - 1, used: s.used + 1 });
        arm(false);
        uid.current += 1;
        setPings((p) => [...p, { id: uid.current, i, kind: 'sonar' }]);
        const [x, y] = centerOf(i);
        sparks.current?.burst(x, y, ['#a6fff0', '#2de0c8'], 18, 0.9, 120);
        playSound('boost', { shakeScreen: false });
        showToast(res.found ? `Sonar found ${res.found} mine${res.found > 1 ? 's' : ''}` : 'Sonar: all clear');
        if (isWon(res.board)) win(res.board);
    }, [commit, setSon, arm, centerOf, showToast, win]);

    const act = useCallback((i, alt) => {
        const ph = phaseRef.current;
        if (ph !== 'ready' && ph !== 'playing') return;
        if (armedRef.current) { scan(i); return; }
        const m = alt ? (modeRef.current === 'dig' ? 'flag' : 'dig') : modeRef.current;
        if (m === 'dig') dig(i); else flag(i);
    }, [dig, flag, scan]);

    // ── touch: tap = current mode, long-press = the other one ──
    const cellAt = (e) => {
        const el = gridRef.current;
        if (!el) return -1;
        const r = el.getBoundingClientRect();
        const b = boardRef.current;
        const sx = r.width / (b.cols * pitch - gap) || 1; // account for any transform (screen shake)
        const x = (e.clientX - r.left) / sx, y = (e.clientY - r.top) / sx;
        const c = Math.floor((x + gap / 2) / pitch), rr = Math.floor((y + gap / 2) / pitch);
        if (c < 0 || rr < 0 || c >= b.cols || rr >= b.rows) return -1;
        return rr * b.cols + c;
    };
    const endPress = () => {
        const p = press.current;
        if (p) clearTimeout(p.timer);
        press.current = null;
        setPressed(null);
    };
    const onDown = (e) => {
        const ph = phaseRef.current;
        if (ph !== 'ready' && ph !== 'playing') return;
        if (press.current) return;
        const i = cellAt(e);
        if (i < 0) return;
        if (e.button === 2) { act(i, true); return; }
        const hidden = boardRef.current.st[i] === 0 || boardRef.current.st[i] === 2;
        const p = { id: e.pointerId, i, x: e.clientX, y: e.clientY, long: false, timer: 0 };
        p.timer = setTimeout(() => {
            if (press.current !== p) return;
            p.long = true;
            setPressed(null);
            act(i, true);
        }, LONG_MS);
        press.current = p;
        uid.current += 1;
        setPressed(hidden && !armedRef.current ? { i, id: uid.current } : null);
    };
    const onMove = (e) => {
        const p = press.current;
        if (!p || p.id !== e.pointerId) return;
        if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 14) endPress();
    };
    const onUp = (e) => {
        const p = press.current;
        if (!p || p.id !== e.pointerId) return;
        const fire = !p.long;
        endPress();
        if (fire) act(p.i, false);
    };

    const setModeTo = (m) => { modeRef.current = m; setMode(m); if (armedRef.current) arm(false); };
    const toggleSonar = () => {
        if (phaseRef.current !== 'playing') return;
        if (armedRef.current) { arm(false); return; }
        if (sonarRef.current.charges <= 0) { playSound('error', { shakeScreen: false }); showToast('Open more tiles to charge'); return; }
        arm(true);
        playSound('boost', { shakeScreen: false, haptic: false });
    };
    const pause = useCallback(() => {
        if (phaseRef.current !== 'playing' && phaseRef.current !== 'ready') return;
        clockStop(clock.current);
        go('paused');
    }, [go]);
    const resume = () => {
        if (phaseRef.current !== 'paused') return;
        if (boardRef.current.mine) { clockRun(clock.current); go('playing'); } else go('ready');
    };
    const openMenu = () => { if (phaseRef.current === 'playing') clockStop(clock.current); go('menu'); setEnd(null); };
    const pick = (key) => newGame(key);

    useEffect(() => {
        const onVis = () => { if (document.hidden) pause(); };
        const onKey = (e) => {
            if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') { if (phaseRef.current === 'paused') resumeRef.current?.(); else pause(); }
            if (e.key === 'f' || e.key === 'F') { const m = modeRef.current === 'dig' ? 'flag' : 'dig'; modeRef.current = m; setMode(m); }
        };
        document.addEventListener('visibilitychange', onVis);
        window.addEventListener('keydown', onKey);
        return () => { document.removeEventListener('visibilitychange', onVis); window.removeEventListener('keydown', onKey); };
    }, [pause]);
    const resumeRef = useRef(null);
    useEffect(() => { resumeRef.current = resume; });

    const openHelp = () => { pause(); setHowto(true); };
    const playFromHelp = () => {
        markSeen();
        setHowto(false);
        if (phaseRef.current === 'paused') resume();
    };

    const left = D.mines - board.flags;
    const need = Math.max(12, Math.round((D.cols * D.rows - D.mines) * 0.3));
    const meterPct = sonar.charges >= SONAR_MAX ? 1 : Math.min(1, sonar.meter / need);
    const live = phase === 'playing' || phase === 'ready';
    const status = armed ? 'Sonar armed — tap the area to scan'
        : phase === 'ready' ? 'Tap any tile to start — the first dig is always safe'
            : mode === 'flag' ? 'Flag mode · tap to flag · long-press to dig'
                : 'Tap to dig · long-press to flag · tap a number to chord';
    const best = bests[diff];

    return (
        <div className="fixed inset-0 flex flex-col text-white select-none overflow-hidden bg-[radial-gradient(ellipse_at_top,#22345e_0%,#0f1a33_52%,#050912_100%)]">
            <style>{`
                .ms-bggrid{background-image:linear-gradient(rgba(120,170,255,.06) 1px,transparent 1px),linear-gradient(90deg,rgba(120,170,255,.06) 1px,transparent 1px);background-size:28px 28px;}
                .ms-sweep{position:absolute;left:50%;top:38%;width:150vmax;height:150vmax;margin:-75vmax 0 0 -75vmax;border-radius:9999px;pointer-events:none;will-change:transform;
                    background:conic-gradient(from 0deg,rgba(45,224,200,.10),rgba(45,224,200,0) 50deg,transparent 360deg);animation:ms-spin 9s linear infinite;}
                @keyframes ms-spin{to{transform:rotate(360deg)}}
                .ms-cover{position:absolute;inset:0;background:linear-gradient(160deg,#7b93c4 0%,#5670a6 48%,#3f5586 100%);
                    box-shadow:inset 0 1.5px 0 rgba(255,255,255,.5),inset 0 -2.5px 0 rgba(10,18,40,.45),0 1.5px 2px rgba(0,0,0,.35);}
                .ms-cover::after{content:'';position:absolute;left:12%;top:8%;width:58%;height:30%;border-radius:9999px;background:linear-gradient(180deg,rgba(255,255,255,.35),rgba(255,255,255,0));}
                .ms-cover-b{background:linear-gradient(160deg,#7089bd 0%,#4f689d 48%,#394e7d 100%);}
                .ms-cover-s{background:linear-gradient(160deg,#5fd6c6 0%,#2f9f93 50%,#226f69 100%);}
                .ms-open{position:absolute;inset:0;background:rgba(8,14,30,.78);box-shadow:inset 0 1.5px 3px rgba(0,0,0,.55),inset 0 -1px 0 rgba(140,170,230,.08);}
                .ms-open-b{background:rgba(13,21,42,.78);}
                .ms-hit{background:radial-gradient(circle at 50% 45%,#ff8a6a,#d6283a 60%,#7a0f1d);box-shadow:0 0 14px rgba(255,80,70,.7);}
                .ms-face{animation:ms-face .32s cubic-bezier(.2,1.4,.4,1) both;}
                @keyframes ms-face{from{transform:scale(.5);opacity:0}to{transform:scale(1);opacity:1}}
                .ms-ghost{animation:ms-ghost .28s cubic-bezier(.4,0,.6,1) both;pointer-events:none;}
                @keyframes ms-ghost{from{transform:scale(1);opacity:1}to{transform:scale(.3) rotate(10deg);opacity:0}}
                .ms-flag{animation:ms-flag .34s cubic-bezier(.2,1.5,.4,1) both;transform-origin:35% 85%;}
                @keyframes ms-flag{from{transform:translateY(-45%) scale(.3) rotate(-25deg);opacity:0}to{transform:none;opacity:1}}
                .ms-press{animation:ms-press ${LONG_MS}ms linear both;}
                @keyframes ms-press{from{transform:scale(.45);opacity:.2}to{transform:scale(1.25);opacity:.95}}
                .ms-nb{animation:ms-nb .5s ease-out both;}
                @keyframes ms-nb{0%{opacity:0;transform:scale(.8)}30%{opacity:1;transform:scale(1)}100%{opacity:0;transform:scale(1)}}
                .ms-ring{animation:ms-ring .9s cubic-bezier(.2,.7,.3,1) both;}
                @keyframes ms-ring{from{transform:scale(.2);opacity:1}to{transform:scale(1);opacity:0}}
                .ms-shine{animation:ms-shine 1.1s cubic-bezier(.4,0,.2,1) .15s both;}
                @keyframes ms-shine{from{transform:translateX(-120%) skewX(-18deg)}to{transform:translateX(260%) skewX(-18deg)}}
                @keyframes ms-ready{0%,100%{transform:scale(1)}50%{transform:scale(1.07)}}
                .ms-ready{animation:ms-ready 1.1s ease-in-out infinite;}
                @keyframes ms-glow{0%,100%{opacity:.55}50%{opacity:1}}
                .ms-armed{animation:ms-glow 1s ease-in-out infinite;}
            `}</style>
            <div className="absolute inset-0 ms-bggrid pointer-events-none" />
            <div className="ms-sweep" />

            <header className="relative z-10 flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2">
                <button onClick={() => navigate('/')} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Back"><ArrowLeft size={20} /></button>
                <div className="flex-1 text-center min-w-0">
                    <div className="font-display font-extrabold text-lg leading-tight tracking-wide">Mine Sweep</div>
                    <button onClick={openMenu} className="mx-auto mt-0.5 inline-flex items-center gap-1 px-2 rounded-full text-[11px] font-bold tracking-[0.18em] text-teal-200/80 bg-white/5 border border-white/10">
                        {D.label.toUpperCase()} · {D.cols}×{D.rows} <ChevronRight size={11} />
                    </button>
                </div>
                <button onClick={openHelp} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="How to play"><HelpCircle size={20} /></button>
                <button onClick={() => (phase === 'paused' ? resume() : pause())} disabled={!live && phase !== 'paused'}
                    className="p-2.5 rounded-xl bg-white/10 border border-white/15 disabled:opacity-30" aria-label={phase === 'paused' ? 'Resume' : 'Pause'}>
                    {phase === 'paused' ? <Play size={20} /> : <Pause size={20} />}
                </button>
            </header>

            <main className="relative z-10 flex-1 min-h-0 flex flex-col items-center justify-center gap-2.5 px-2 pb-[max(env(safe-area-inset-bottom),10px)]">
                {/* HUD */}
                <div className="flex items-stretch gap-2 w-full max-w-[400px]">
                    <div className="flex-1 flex items-center gap-2 rounded-2xl bg-black/35 border border-white/10 px-3 py-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,.08)]">
                        <span className="w-8 h-8 shrink-0 grid place-items-center rounded-xl bg-[#ff5a5a]/15 text-[#ff8f8f]"><Bomb size={17} /></span>
                        <div className="min-w-0">
                            <div className="text-[10px] font-black tracking-[0.25em] text-white/45">MINES</div>
                            <motion.div key={left} initial={{ scale: 1.18 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 18 }}
                                className="origin-left font-mono text-xl font-black leading-tight tabular-nums text-[#ffd0d0]">{left}</motion.div>
                        </div>
                    </div>
                    <button onClick={() => newGame()} className="w-[52px] rounded-2xl bg-white/10 border border-white/15 grid place-items-center" aria-label="New game"><RotateCcw size={20} /></button>
                    <div className="flex-1 flex items-center justify-end gap-2 rounded-2xl bg-black/35 border border-white/10 px-3 py-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,.08)]">
                        <div className="min-w-0 text-right">
                            <div className="text-[10px] font-black tracking-[0.25em] text-white/45">{best ? `BEST ${fmt(best)}` : 'TIME'}</div>
                            <div className="font-mono text-xl font-black leading-tight tabular-nums text-teal-100"><ClockText getMs={getMs} /></div>
                        </div>
                        <span className="w-8 h-8 shrink-0 grid place-items-center rounded-xl bg-teal-300/15 text-teal-200"><Timer size={17} /></span>
                    </div>
                </div>

                {/* field */}
                <div className="relative rounded-[18px] p-[2px]" style={{ background: armed ? 'linear-gradient(160deg,#a6fff0,#22c7b0 50%,#0b5c54)' : 'linear-gradient(160deg,#9fb6e6,#34497a 50%,#16213d)', boxShadow: armed ? '0 0 26px rgba(45,224,200,.45), 0 18px 40px rgba(0,0,0,.55)' : '0 18px 40px rgba(0,0,0,.55)' }}>
                    <div className="relative rounded-[16px] overflow-hidden touch-none" style={{ padding: PAD, background: 'radial-gradient(ellipse at 50% 30%,#16244a,#0a1226 75%)' }}
                        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={endPress} onPointerLeave={endPress}
                        onContextMenu={(e) => e.preventDefault()}>
                        <div ref={gridRef} className="relative grid" style={{ gridTemplateColumns: `repeat(${D.cols}, ${cell}px)`, gap, width: fieldW, height: fieldH }}>
                            {Array.from(board.st, (st, i) => (
                                <Cell key={`${board.cols}-${i}`} st={st} n={board.adj ? board.adj[i] : 0} delay={board.delay[i]}
                                    odd={((i % board.cols) + Math.floor(i / board.cols)) % 2 === 1} size={cell} />
                            ))}
                            {pressed && (
                                <div key={pressed.id} className="absolute pointer-events-none grid place-items-center" style={{ left: (pressed.i % D.cols) * pitch, top: Math.floor(pressed.i / D.cols) * pitch, width: cell, height: cell }}>
                                    <div className="ms-press w-full h-full rounded-full border-[3px]" style={{ borderColor: mode === 'dig' ? '#ff8f8f' : '#a6fff0' }} />
                                </div>
                            )}
                            {flash && flash.cells.map((i) => (
                                <div key={`${flash.id}-${i}`} className="ms-nb absolute pointer-events-none rounded-md bg-amber-200/35 border border-amber-200/70"
                                    style={{ left: (i % D.cols) * pitch, top: Math.floor(i / D.cols) * pitch, width: cell, height: cell }} />
                            ))}
                            {pings.map((p) => {
                                const span = pitch * (p.kind === 'boom' ? 7 : 3.4);
                                return (
                                    <div key={p.id} className="ms-ring absolute pointer-events-none rounded-full"
                                        onAnimationEnd={() => setPings((arr) => arr.filter((q) => q.id !== p.id))}
                                        style={{
                                            left: (p.i % D.cols) * pitch + cell / 2 - span / 2, top: Math.floor(p.i / D.cols) * pitch + cell / 2 - span / 2, width: span, height: span,
                                            border: `3px solid ${p.kind === 'boom' ? '#ffb347' : '#2de0c8'}`, boxShadow: `0 0 18px ${p.kind === 'boom' ? '#ff5a4f' : '#2de0c8'}`,
                                        }} />
                                );
                            })}
                        </div>
                        <canvas ref={sparkCv} className="absolute left-0 top-0 pointer-events-none" />
                        {phase === 'won' && <div className="absolute inset-0 pointer-events-none overflow-hidden"><div className="ms-shine absolute top-0 bottom-0 w-1/3" style={{ background: 'linear-gradient(90deg,transparent,rgba(200,255,245,.35),transparent)' }} /></div>}
                        {phase === 'paused' && (
                            <div className="absolute inset-0 grid place-items-center bg-[#0a1226]/95">
                                <div className="text-center px-4">
                                    <div className="font-display text-2xl font-black">Paused</div>
                                    <div className="mt-1 text-sm text-white/60">The field is hidden while paused</div>
                                    <button onClick={resume} className={`mt-4 w-48 min-h-[48px] mx-auto ${CTA}`}><Play size={18} fill="currentColor" /> Resume</button>
                                    <button onClick={() => newGame()} className="mt-2 w-48 mx-auto min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl bg-white/10 border border-white/15 text-sm font-bold"><RotateCcw size={15} /> Restart</button>
                                </div>
                            </div>
                        )}
                    </div>
                    <AnimatePresence>
                        {toast && (
                            <motion.div key={toast.id} initial={{ opacity: 0, y: 8, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -8 }}
                                className="absolute left-1/2 -translate-x-1/2 -top-3 z-20 whitespace-nowrap rounded-full px-3 py-1 text-[12px] font-black text-[#032a26] bg-gradient-to-b from-[#c8fff6] to-[#2de0c8] shadow-[0_6px_18px_rgba(45,224,200,.45)]">
                                {toast.text}
                            </motion.div>
                        )}
                    </AnimatePresence>
                </div>

                {/* controls */}
                <div className="flex items-stretch gap-2 w-full max-w-[400px]">
                    <div className="relative flex-1 grid grid-cols-2 p-1 rounded-2xl bg-black/40 border border-white/10">
                        <motion.div className="absolute top-1 bottom-1 rounded-xl" layout transition={{ type: 'spring', stiffness: 520, damping: 34 }}
                            style={{ left: mode === 'dig' ? 4 : '50%', width: 'calc(50% - 4px)', background: mode === 'dig' ? 'linear-gradient(180deg,#ffd27a,#f59e0b)' : 'linear-gradient(180deg,#ff8f9a,#e23a4f)', boxShadow: '0 3px 0 rgba(0,0,0,.35), inset 0 1px 0 rgba(255,255,255,.5)' }} />
                        <button onClick={() => setModeTo('dig')} className={`relative min-h-[48px] flex items-center justify-center gap-1.5 font-display font-black ${mode === 'dig' ? 'text-[#3a1a05]' : 'text-white/70'}`}><Shovel size={18} /> Dig</button>
                        <button onClick={() => setModeTo('flag')} className={`relative min-h-[48px] flex items-center justify-center gap-1.5 font-display font-black ${mode === 'flag' ? 'text-white' : 'text-white/70'}`}><Flag size={18} /> Flag</button>
                    </div>
                    <button onClick={toggleSonar} disabled={phase !== 'playing'}
                        className={`relative w-[64px] rounded-2xl border grid place-items-center disabled:opacity-40 ${armed ? 'bg-teal-400/30 border-teal-200/70 ms-armed' : 'bg-white/10 border-white/15'} ${sonar.charges > 0 && !armed && phase === 'playing' ? 'ms-ready' : ''}`}
                        style={sonar.charges > 0 ? { boxShadow: '0 0 16px rgba(45,224,200,.45)' } : undefined} aria-label={armed ? 'Cancel sonar' : 'Use sonar'}>
                        <span className="absolute inset-[5px] rounded-xl" style={{ background: `conic-gradient(rgba(45,224,200,.38) ${meterPct * 360}deg, transparent 0)` }} />
                        <Radar size={22} className={`relative ${sonar.charges > 0 ? 'text-teal-100' : 'text-white/70'}`} />
                        <span className="absolute -top-1.5 -right-1.5 min-w-5 h-5 px-1 grid place-items-center rounded-full bg-teal-300 text-[11px] font-black text-teal-950">{sonar.charges}</span>
                    </button>
                </div>
                <div className="text-[11px] font-semibold text-teal-50/55 tracking-wide text-center px-2">{status}</div>
            </main>

            {/* difficulty picker */}
            <Modal open={phase === 'menu' && !howto} z={70}>
                <div className="text-center">
                    <div className="text-[11px] font-black tracking-[0.35em] text-teal-200/80">CHOOSE A FIELD</div>
                    <div className="mt-1 font-display text-[28px] font-black leading-none">Mine Sweep</div>
                </div>
                <div className="mt-4 space-y-2">
                    {ORDER.map((k) => {
                        const d = DIFFS[k];
                        return (
                            <button key={k} onClick={() => pick(k)} className={`w-full min-h-[58px] flex items-center gap-3 rounded-2xl px-3 py-2 text-left border ${k === diff ? 'bg-teal-300/15 border-teal-200/50' : 'bg-white/[.06] border-white/10'}`}>
                                <span className="w-11 h-11 shrink-0 rounded-xl grid place-items-center font-display font-black text-lg" style={{ background: k === 'easy' ? 'linear-gradient(180deg,#a7f3d0,#10b981)' : k === 'medium' ? 'linear-gradient(180deg,#fde68a,#f59e0b)' : 'linear-gradient(180deg,#fda4af,#e11d48)', color: '#0b1226', boxShadow: 'inset 0 1px 0 rgba(255,255,255,.6), 0 3px 0 rgba(0,0,0,.35)' }}>{d.mines}</span>
                                <span className="flex-1 min-w-0">
                                    <span className="block font-display font-black text-[16px] leading-tight">{d.label}</span>
                                    <span className="block text-[12px] text-white/55">{d.cols}×{d.rows} · {d.mines} mines</span>
                                </span>
                                <span className="text-right">
                                    <span className="flex items-center justify-end gap-1 text-[10px] font-black tracking-[0.15em] text-amber-200/70"><Crown size={11} /> BEST</span>
                                    <span className="block font-mono text-sm font-black text-amber-100">{bests[k] ? fmtFine(bests[k]) : '—'}</span>
                                </span>
                            </button>
                        );
                    })}
                </div>
                <button onClick={() => navigate('/')} className="mt-3 w-full min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl bg-white/10 border border-white/15 text-sm font-bold"><House size={15} /> Home</button>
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
                        ) : <div className={`text-[11px] font-black tracking-[0.35em] ${end.win ? 'text-teal-200/80' : 'text-rose-300/80'}`}>{end.win ? 'FIELD CLEARED' : 'BOOM!'}</div>}
                        <div className="mt-2 font-display text-[54px] font-black tabular-nums leading-none" style={{ color: end.win ? '#e9fffb' : '#ffe1e1', textShadow: `0 4px 0 rgba(0,0,0,.35), 0 0 24px ${end.win ? 'rgba(45,224,200,.45)' : 'rgba(255,90,90,.45)'}` }}>
                            {end.win ? fmtFine(end.ms) : `${end.progress}%`}
                        </div>
                        <div className="mt-1 text-[12px] font-bold text-white/55">{end.win ? `${D.label} field · time` : 'of the field cleared'}</div>
                        <div className="mt-3 flex items-center justify-center gap-1.5 text-sm font-bold text-amber-200"><Crown size={16} className="fill-amber-300 text-amber-400" /> Best {bests[diff] ? fmtFine(bests[diff]) : '—'}</div>
                        {end.win && end.pure && (
                            <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.45 }}
                                className="mt-3 mx-auto inline-flex items-center gap-1.5 rounded-full border border-teal-200/40 bg-teal-300/10 px-3 py-1 text-[12px] font-black text-teal-100">
                                <Radar size={13} /> Pure sweep · no sonar used
                            </motion.div>
                        )}
                        <div className="mt-4 grid grid-cols-3 gap-2">
                            {[['TIME', fmt(end.ms)], ['MINES', D.mines], ['SONAR', sonar.used]].map(([k, v]) => (
                                <div key={k} className="rounded-xl bg-black/30 border border-white/10 py-1.5">
                                    <div className="text-[10px] font-black tracking-[0.18em] text-white/50">{k}</div>
                                    <div className="font-mono text-base font-black text-teal-100">{v}</div>
                                </div>
                            ))}
                        </div>
                        <div className="mt-5 flex gap-2">
                            <button onClick={() => navigate('/')} className="flex-1 min-h-[48px] rounded-2xl font-black bg-white/10 border border-white/15 flex items-center justify-center gap-1.5"><House size={17} /> Home</button>
                            <button onClick={() => newGame()} className={`flex-[1.5] min-h-[48px] ${CTA}`}><RotateCcw size={18} /> Play again</button>
                        </div>
                        <button onClick={openMenu} className="mt-2 w-full min-h-[44px] rounded-xl text-sm font-bold text-white/70 bg-white/[.04] border border-white/10">Change difficulty</button>
                    </div>
                )}
            </Modal>

            {/* how to play */}
            <Modal open={howto} z={90}>
                <div className="text-[11px] font-black tracking-[0.35em] text-teal-200/80 text-center">HOW TO PLAY</div>
                <div className="mt-1 font-display text-2xl font-extrabold text-center">Mine Sweep</div>
                <div className="mt-4 space-y-2.5">
                    {[
                        [<Shovel key="i" size={14} />, 'Dig every safe tile', 'numbers count the mines touching that tile · first dig is always safe'],
                        [<Flag key="i" size={14} />, 'Flag the mines', 'long-press a tile, or switch to Flag mode · tap a finished number to open its neighbours'],
                        [<Radar key="i" size={14} />, 'Sonar (optional)', 'opening tiles charges it · it scans a 3×3 area and safely flags the mines inside'],
                    ].map(([icon, a, b], i) => (
                        <div key={a} className="flex items-start gap-3">
                            <span className="shrink-0 w-7 h-7 rounded-full grid place-items-center text-[#032a26]" style={{ background: i === 2 ? 'linear-gradient(180deg,#c8fff6,#2de0c8)' : i === 1 ? 'linear-gradient(180deg,#ffc2c8,#ff4d5e)' : 'linear-gradient(180deg,#ffe29a,#f59e0b)' }}>{icon}</span>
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
