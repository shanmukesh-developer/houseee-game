import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Pause, Play, RotateCcw, House, Trophy, Undo2 } from 'lucide-react';
import { playSound } from '../utils/audio';

// ── Tile 2048: slide, merge, reach 2048 (and beyond) ──
const N = 4;
const BEST_KEY = 'sv_2048_best';
const UNDOS = 3;
const SLIDE_MS = 105;
let uid = 1;

const readBest = () => {
    try { return Math.max(0, parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0); } catch { return 0; }
};
const saveBest = (n) => {
    try { localStorage.setItem(BEST_KEY, String(n)); } catch { /* storage blocked */ }
};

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
function tileFace(v, cell) {
    const col = tileColor(v);
    const digits = String(v).length;
    const fs = cell * (digits <= 2 ? 0.44 : digits === 3 ? 0.36 : digits === 4 ? 0.29 : 0.23);
    return {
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
}

function Tile({ t, cell, gap }) {
    const x = gap + t.c * (cell + gap);
    const y = gap + t.r * (cell + gap);
    return (
        <motion.div
            className="absolute left-0 top-0"
            style={{ width: cell, height: cell, zIndex: t.gone ? 1 : 2 }}
            initial={t.born ? { x, y, scale: 0, opacity: 0 } : false}
            animate={{ x, y, scale: 1, opacity: 1 }}
            transition={{
                x: { duration: SLIDE_MS / 1000, ease: 'easeOut' },
                y: { duration: SLIDE_MS / 1000, ease: 'easeOut' },
                scale: { type: 'spring', stiffness: 520, damping: 26, delay: t.born ? 0.06 : 0 },
                opacity: { duration: 0.08, delay: t.born ? 0.06 : 0 },
            }}
        >
            <motion.div
                key={t.pop}
                initial={t.pop ? { scale: 1.24 } : false}
                animate={{ scale: 1 }}
                transition={{ type: 'spring', stiffness: 480, damping: 15 }}
                className="relative grid place-items-center font-display font-black tabular-nums overflow-hidden"
                style={tileFace(t.v, cell)}
            >
                <span className="absolute left-[9%] top-[7%] w-[58%] h-[26%] rounded-full bg-white/30 blur-[1px] pointer-events-none" />
                <span className="relative leading-none">{t.v}</span>
            </motion.div>
        </motion.div>
    );
}

const fitBoard = () => {
    if (typeof window === 'undefined') return 340;
    return Math.floor(Math.max(250, Math.min(440, window.innerWidth - 28, window.innerHeight - 270)));
};

const EMPTY = { tiles: [], score: 0, undo: null, undos: UNDOS, won: false };

function Card({ children }) {
    return (
        <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="absolute inset-0 z-30 grid place-items-center rounded-[18px] bg-[#1a0d07]/75 backdrop-blur-[3px] px-4"
        >
            <motion.div
                initial={{ scale: 0.9, y: 12 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 320, damping: 24 }}
                className="w-full max-w-[290px] text-center rounded-3xl px-4 py-4 border border-amber-200/20 bg-[linear-gradient(180deg,rgba(66,38,22,.96),rgba(28,15,9,.96))] shadow-[0_20px_50px_rgba(0,0,0,.6),inset_0_1px_0_rgba(255,255,255,.14)]"
            >
                {children}
            </motion.div>
        </motion.div>
    );
}

export default function Tile2048() {
    const navigate = useNavigate();
    const [phase, setPhase] = useState('menu'); // menu | playing | paused | won | over
    const [game, setGame] = useState(EMPTY);
    const [best, setBest] = useState(readBest);
    const [gain, setGain] = useState(null);
    const [size, setSize] = useState(fitBoard);

    const phaseRef = useRef('menu');
    const gameRef = useRef(EMPTY);
    const pending = useRef(null);
    const swipe = useRef(null);
    const gainId = useRef(0);

    const go = useCallback((p) => { phaseRef.current = p; setPhase(p); }, []);
    const commit = useCallback((g) => { gameRef.current = g; setGame(g); }, []);

    useEffect(() => {
        const onResize = () => setSize(fitBoard());
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, []);

    // Finish the sliding step: drop merged-away tiles, double survivors, spawn a new tile.
    const finish = useCallback(() => {
        if (!pending.current) return;
        clearTimeout(pending.current);
        pending.current = null;
        const g = gameRef.current;
        const tiles = spawn(settle(g.tiles));
        let next = { ...g, tiles };
        if (next.score > readBest()) { saveBest(next.score); setBest(next.score); }
        if (!g.won && tiles.some((t) => t.v >= 2048)) {
            next = { ...next, won: true };
            commit(next);
            go('won');
            playSound('win');
            return;
        }
        commit(next);
        if (!canMove(tiles)) { go('over'); playSound('lose'); }
    }, [commit, go]);

    const move = useCallback((dir) => {
        if (phaseRef.current !== 'playing') return;
        finish();
        if (phaseRef.current !== 'playing') return;
        const g = gameRef.current;
        const res = slide(g.tiles, dir);
        if (!res.moved) return;
        commit({ ...g, tiles: res.tiles, score: g.score + res.gained, undo: { tiles: g.tiles, score: g.score } });
        if (res.gained) { gainId.current += 1; setGain({ id: gainId.current, v: res.gained }); }
        if (res.top >= 256) playSound('combo');
        else if (res.merges) playSound('pop');
        else playSound('move', { haptic: false });
        pending.current = setTimeout(finish, SLIDE_MS);
    }, [commit, finish]);

    const undo = useCallback(() => {
        const g = gameRef.current;
        if (!g.undo || g.undos <= 0) { playSound('error', { shakeScreen: false }); return; }
        if (pending.current) { clearTimeout(pending.current); pending.current = null; }
        commit({ ...g, tiles: g.undo.tiles.map((t) => ({ ...t, born: false, gone: false, nv: 0 })), score: g.undo.score, undo: null, undos: g.undos - 1 });
        playSound('turn', { haptic: false });
        if (phaseRef.current === 'over') go('playing');
    }, [commit, go]);

    const newGame = useCallback(() => {
        if (pending.current) { clearTimeout(pending.current); pending.current = null; }
        commit({ tiles: spawn(spawn([])), score: 0, undo: null, undos: UNDOS, won: false });
        setGain(null);
        go('playing');
        playSound('turn');
    }, [commit, go]);

    // keyboard + auto-pause when the app is hidden
    useEffect(() => {
        const KEYS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', a: 'left', d: 'right', w: 'up', s: 'down' };
        const onKey = (e) => {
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
    }, [move, undo, go]);

    // swipe: fire as soon as the finger passes the threshold
    const onDown = (e) => {
        if (e.target.closest?.('button')) return;
        if (phaseRef.current !== 'playing') return;
        swipe.current = { x: e.clientX, y: e.clientY, done: false };
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    };
    const onMove = (e) => {
        const s = swipe.current;
        if (!s || s.done) return;
        const dx = e.clientX - s.x, dy = e.clientY - s.y;
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 26) return;
        s.done = true;
        move(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'));
    };
    const onUp = () => { swipe.current = null; };

    const inner = size - 20;
    const gap = Math.max(6, Math.round(inner * 0.03));
    const cell = (inner - gap * (N + 1)) / N;
    const shownBest = Math.max(best, game.score);

    return (
        <div className="fixed inset-0 flex flex-col text-white select-none overflow-hidden bg-[radial-gradient(ellipse_at_top,#5c301a_0%,#2a140c_55%,#110705_100%)]">
            <style>{`
                .t48-scan{background:repeating-linear-gradient(0deg,rgba(0,0,0,.16) 0px,rgba(0,0,0,.16) 1px,transparent 1px,transparent 3px);}
                .t48-glow{text-shadow:0 0 12px rgba(255,179,71,.65),0 2px 0 rgba(0,0,0,.45);}
                .t48-title{text-shadow:0 0 20px rgba(255,170,80,.55),0 3px 0 #5a2a10;}
            `}</style>

            <header className="flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2">
                <button onClick={() => navigate('/')} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Back"><ArrowLeft size={20} /></button>
                <div className="flex-1 text-center">
                    <div className="font-display font-extrabold text-lg leading-tight tracking-wide">Tile 2048</div>
                    <div className="text-[10px] font-bold tracking-[0.25em] text-amber-200/70">RETRO CLASSIC</div>
                </div>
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
                className="flex-1 min-h-0 flex flex-col items-center justify-center gap-4 px-3 pb-[max(env(safe-area-inset-bottom),12px)] touch-none"
                onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
            >
                {/* HUD */}
                <div className="flex items-stretch gap-2" style={{ width: size }}>
                    <div className="relative flex-1 rounded-2xl bg-black/35 border border-amber-200/15 px-3 py-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,.08)]">
                        <div className="text-[9px] font-black tracking-[0.3em] text-amber-200/60">SCORE</div>
                        <div className="font-mono text-2xl font-black leading-tight tabular-nums text-amber-100 t48-glow">{game.score.toLocaleString('en-IN')}</div>
                        <AnimatePresence>
                            {gain && (
                                <motion.div
                                    key={gain.id}
                                    initial={{ opacity: 1, y: 0 }} animate={{ opacity: 0, y: -26 }} exit={{ opacity: 0 }}
                                    transition={{ duration: 0.7, ease: 'easeOut' }}
                                    className="absolute right-3 top-2 font-mono font-black text-amber-300 pointer-events-none t48-glow"
                                >
                                    +{gain.v}
                                </motion.div>
                            )}
                        </AnimatePresence>
                    </div>
                    <div className="flex-1 rounded-2xl bg-black/35 border border-amber-200/15 px-3 py-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,.08)]">
                        <div className="text-[9px] font-black tracking-[0.3em] text-amber-200/60 flex items-center gap-1"><Trophy size={9} /> BEST</div>
                        <div className="font-mono text-2xl font-black leading-tight tabular-nums text-amber-100 t48-glow">{shownBest.toLocaleString('en-IN')}</div>
                    </div>
                    <button
                        onClick={undo}
                        disabled={phase !== 'playing' || !game.undo || game.undos <= 0}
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

                {/* console bezel + CRT well */}
                <div
                    className="relative rounded-[24px] p-[10px]"
                    style={{ width: size, height: size, background: 'linear-gradient(160deg,#9a6a45 0%,#5e3a22 45%,#331d10 100%)', boxShadow: '0 22px 44px rgba(0,0,0,.55), inset 0 2px 0 rgba(255,225,190,.35), inset 0 -3px 0 rgba(0,0,0,.4)' }}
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
                        {game.tiles.map((t) => <Tile key={t.id} t={t} cell={cell} gap={gap} />)}
                        <div className="t48-scan absolute inset-0 z-10 pointer-events-none opacity-60" />
                        <div className="absolute inset-0 z-10 pointer-events-none bg-[radial-gradient(ellipse_at_center,transparent_60%,rgba(0,0,0,.35)_100%)]" />
                    </div>

                    <AnimatePresence>
                        {phase === 'menu' && (
                            <Card key="menu">
                                <div className="text-[10px] font-black tracking-[0.35em] text-amber-300/80">RETRO CLASSIC</div>
                                <div className="t48-title mt-1 font-mono text-[32px] leading-none font-black text-amber-50">TILE<br />2048</div>
                                <div className="mt-3 inline-flex items-center gap-1.5 text-xs font-bold text-amber-200 bg-black/40 border border-white/10 px-3 py-1 rounded-full">
                                    <Trophy size={13} /> Best {best.toLocaleString('en-IN')}
                                </div>
                                <div className="mt-3 flex justify-center gap-1.5">
                                    {[2, 8, 64, 512, 2048].map((v) => (
                                        <div key={v} className="relative grid place-items-center font-display font-black overflow-hidden" style={tileFace(v, 36)}>
                                            <span className="relative leading-none text-[10px]">{v}</span>
                                        </div>
                                    ))}
                                </div>
                                <button onClick={newGame} className="btn-primary w-full mt-4" style={{ background: 'linear-gradient(135deg,#fbbf24,#ea580c)' }}>
                                    <Play size={18} /> Play
                                </button>
                                <div className="mt-3 text-[11px] text-white/55">Swipe to slide · merge twins · 3 undos</div>
                            </Card>
                        )}
                        {phase === 'paused' && (
                            <Card key="pause">
                                <div className="t48-title font-mono text-2xl font-black text-amber-50">PAUSED</div>
                                <div className="mt-1 text-sm text-white/60">Score {game.score.toLocaleString('en-IN')}</div>
                                <button onClick={() => go('playing')} className="btn-primary w-full mt-4" style={{ background: 'linear-gradient(135deg,#fbbf24,#ea580c)' }}><Play size={18} /> Resume</button>
                                <div className="mt-2 grid grid-cols-2 gap-2">
                                    <button onClick={newGame} className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-white/10 border border-white/15 text-sm font-bold"><RotateCcw size={15} /> Restart</button>
                                    <button onClick={() => navigate('/')} className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-white/10 border border-white/15 text-sm font-bold"><House size={15} /> Home</button>
                                </div>
                            </Card>
                        )}
                        {phase === 'won' && (
                            <Card key="won">
                                <div className="text-[10px] font-black tracking-[0.35em] text-teal-200/80">YOU DID IT</div>
                                <div className="mt-2 mx-auto relative grid place-items-center font-display font-black overflow-hidden" style={tileFace(2048, 72)}>
                                    <span className="relative leading-none">2048</span>
                                </div>
                                <div className="mt-3 text-sm text-white/70">Score {game.score.toLocaleString('en-IN')}</div>
                                <button onClick={() => go('playing')} className="btn-primary w-full mt-4" style={{ background: 'linear-gradient(135deg,#2dd4bf,#0f766e)' }}><Play size={18} /> Keep going</button>
                                <button onClick={newGame} className="mt-2 w-full flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-white/10 border border-white/15 text-sm font-bold"><RotateCcw size={15} /> New game</button>
                            </Card>
                        )}
                        {phase === 'over' && (
                            <Card key="over">
                                <div className="text-[10px] font-black tracking-[0.35em] text-amber-300/80">NO MOVES LEFT</div>
                                <div className="t48-title mt-1 font-mono text-3xl font-black text-amber-50">GAME OVER</div>
                                <div className="mt-3 font-mono text-4xl font-black tabular-nums text-amber-100 t48-glow">{game.score.toLocaleString('en-IN')}</div>
                                {game.score > 0 && game.score >= best
                                    ? <div className="mt-2 inline-flex items-center gap-1.5 text-xs font-black text-amber-950 bg-amber-300 px-3 py-1 rounded-full"><Trophy size={13} /> New best!</div>
                                    : <div className="mt-2 text-sm text-white/60">Best {best.toLocaleString('en-IN')}</div>}
                                <button onClick={newGame} className="btn-primary w-full mt-4" style={{ background: 'linear-gradient(135deg,#fbbf24,#ea580c)' }}><RotateCcw size={18} /> Play again</button>
                                <div className="mt-2 grid grid-cols-2 gap-2">
                                    <button onClick={undo} disabled={!game.undo || game.undos <= 0} className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-white/10 border border-white/15 text-sm font-bold disabled:opacity-35"><Undo2 size={15} /> Undo ({game.undos})</button>
                                    <button onClick={() => navigate('/')} className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-white/10 border border-white/15 text-sm font-bold"><House size={15} /> Home</button>
                                </div>
                            </Card>
                        )}
                    </AnimatePresence>
                </div>

                <div className="text-[11px] font-semibold text-amber-100/45 tracking-wide">Swipe or use arrow keys</div>
            </main>
        </div>
    );
}
