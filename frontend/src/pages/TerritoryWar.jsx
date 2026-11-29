import React, { useContext, useEffect, useRef, useState } from 'react';
import { AppContext } from '../context/AppContext';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Copy, Check, Trophy, RotateCcw, Clock, Users } from 'lucide-react';
import VFXOverlay from '../components/VFXOverlay';
import EmojiOverlay from '../components/EmojiOverlay';
import VoiceChat from '../components/VoiceChat';
import { playSound } from '../utils/audio';

// Territory War — raised isometric-feel tiles, glossy pawns with trails.
// Server protocol (unchanged): emit moveTerritory { roomCode, userId, r, c } (one step, diagonals allowed),
// startGame / restartGame; state: grid[15][15] of owner ids, positions {id:{r,c}}, colors, scores, timeLeft, history.

const GRID = 15;
const TOTAL = GRID * GRID;
const TILT = 24; // board tilt in degrees

const PALETTE = {
    red: '#ff5d73', blue: '#4f8dff', green: '#34d399', yellow: '#fbbf24',
    purple: '#a78bfa', orange: '#fb923c', pink: '#f472b6', cyan: '#22d3ee', gray: '#94a3b8',
};
const colorOf = (c) => PALETTE[c] || PALETTE.gray;
const initialOf = (p) => (p?.avatar && !/^a\d+$/.test(p.avatar) && [...p.avatar].length <= 2 ? p.avatar : (p?.name || '?').trim().charAt(0).toUpperCase());

function mix(hex, amt) {
    const n = parseInt(hex.replace('#', ''), 16);
    const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => Math.max(0, Math.min(255, Math.round(amt >= 0 ? v + (255 - v) * amt : v * (1 + amt)))));
    return `rgb(${ch.join(',')})`;
}

function useViewport() {
    const [vp, setVp] = useState({ w: window.innerWidth, h: window.innerHeight });
    useEffect(() => {
        const on = () => setVp({ w: window.innerWidth, h: window.innerHeight });
        window.addEventListener('resize', on);
        return () => window.removeEventListener('resize', on);
    }, []);
    return vp;
}

function Joystick({ size = 128, vecRef, accent = '#22d3ee' }) {
    const baseRef = useRef(null);
    const pid = useRef(null);
    const [knob, setKnob] = useState({ x: 0, y: 0 });
    const update = (e) => {
        const r = baseRef.current.getBoundingClientRect();
        let dx = e.clientX - (r.left + r.width / 2);
        let dy = e.clientY - (r.top + r.height / 2);
        const max = r.width * 0.36;
        const d = Math.hypot(dx, dy);
        if (d > max) { dx = (dx / d) * max; dy = (dy / d) * max; }
        setKnob({ x: dx, y: dy });
        vecRef.current = { x: dx / max, y: dy / max };
    };
    const down = (e) => { e.preventDefault(); pid.current = e.pointerId; try { baseRef.current.setPointerCapture(e.pointerId); } catch { /* */ } update(e); };
    const move = (e) => { if (pid.current === e.pointerId) update(e); };
    const up = (e) => { if (pid.current !== e.pointerId) return; pid.current = null; setKnob({ x: 0, y: 0 }); vecRef.current = { x: 0, y: 0 }; };
    const active = knob.x !== 0 || knob.y !== 0;
    return (
        <div ref={baseRef} data-fx="off" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
            className="relative rounded-full select-none" style={{ width: size, height: size, touchAction: 'none' }} aria-label="Move joystick">
            <div className="absolute inset-0 rounded-full border border-white/20"
                style={{ background: 'radial-gradient(circle at 50% 40%, rgba(255,255,255,0.14), rgba(15,20,50,0.6) 70%)', boxShadow: `inset 0 2px 10px rgba(0,0,0,0.5), 0 0 ${active ? 22 : 10}px ${accent}55` }} />
            {[0, 45, 90, 135, 180, 225, 270, 315].map(a => (
                <div key={a} className="absolute left-1/2 top-1/2 w-0 h-0" style={{ transform: `rotate(${a}deg) translateY(-${size * 0.41}px)` }}>
                    <div className={`-translate-x-1/2 -translate-y-1/2 border-x-[4px] border-x-transparent ${a % 90 === 0 ? 'border-b-[6px] border-b-white/45' : 'border-b-[4px] border-b-white/20'}`} />
                </div>
            ))}
            <div className="absolute left-1/2 top-1/2 rounded-full pointer-events-none"
                style={{
                    width: size * 0.44, height: size * 0.44, marginLeft: -size * 0.22, marginTop: -size * 0.22,
                    transform: `translate(${knob.x}px, ${knob.y}px)`, transition: active ? 'none' : 'transform 160ms ease-out',
                    background: `radial-gradient(circle at 35% 30%, #ffffff 0%, ${accent} 38%, ${mix(accent, -0.45)} 100%)`,
                    boxShadow: `0 6px 14px rgba(0,0,0,0.45), 0 0 18px ${accent}88`,
                }} />
        </div>
    );
}

function Pawn({ color, size, isMe }) {
    const id = `twp-${color.replace('#', '')}`;
    return (
        <svg viewBox="0 0 40 56" width={size} height={size * 1.4} className="overflow-visible block">
            <defs>
                <radialGradient id={`${id}-b`} cx="0.35" cy="0.3" r="0.8">
                    <stop offset="0" stopColor={mix(color, 0.6)} />
                    <stop offset="0.5" stopColor={color} />
                    <stop offset="1" stopColor={mix(color, -0.5)} />
                </radialGradient>
            </defs>
            {/* base */}
            <ellipse cx="20" cy="49" rx="15" ry="6" fill={mix(color, -0.55)} />
            <ellipse cx="20" cy="46.5" rx="15" ry="6" fill={`url(#${id}-b)`} />
            {/* body */}
            <path d="M11 46 C12 36 15 31 16 26 L24 26 C25 31 28 36 29 46 Z" fill={`url(#${id}-b)`} />
            <ellipse cx="20" cy="26" rx="8" ry="2.6" fill={mix(color, -0.35)} />
            {/* head */}
            <circle cx="20" cy="16" r="11" fill={`url(#${id}-b)`} stroke={isMe ? '#fff' : mix(color, -0.4)} strokeWidth={isMe ? 2 : 1} />
            <ellipse cx="15.5" cy="11" rx="4.5" ry="2.6" fill="#fff" opacity="0.6" transform="rotate(-30 15.5 11)" />
            <path d="M14 38 C14.5 33 16 30 17 28" stroke="#fff" strokeOpacity="0.4" strokeWidth="1.6" fill="none" strokeLinecap="round" />
        </svg>
    );
}

export default function TerritoryWar() {
    const { user, socket, roomCode, gameState, setRoomCode, setGameType } = useContext(AppContext);
    const navigate = useNavigate();
    const vp = useViewport();

    const gs = gameState || {
        players: [], status: 'waiting', grid: Array(GRID).fill(null).map(() => Array(GRID).fill(null)),
        positions: {}, colors: {}, scores: {}, timeLeft: 60, history: [],
    };
    const players = gs.players || [];
    const grid = gs.grid || [];
    const positions = gs.positions || {};
    const isHost = gs.hostId === user?.id;
    const amIPlaying = players.some(p => p.id === user?.id);
    const myColor = colorOf(gs.colors?.[user?.id]);
    const status = gs.status;

    const [copied, setCopied] = useState(false);
    const [vfx, setVfx] = useState(0);
    const [claims, setClaims] = useState([]); // recent claim rings
    const [trails, setTrails] = useState({}); // id -> [{r,c,k}]

    const joyRef = useRef({ x: 0, y: 0 });
    const keysRef = useRef({});
    const posRef = useRef(null);
    const lastSendRef = useRef(0);
    const prevRef = useRef(null);
    const seenHist = useRef(null);
    const ctxRef = useRef({});
    ctxRef.current = { status, roomCode, userId: user?.id, socket, amIPlaying };

    // ---------- diff incoming state ----------
    useEffect(() => {
        const prev = prevRef.current;
        const mine = gs.positions?.[user?.id];
        if (mine && (!posRef.current || Date.now() - lastSendRef.current > 300)) posRef.current = { ...mine };

        const hist = gs.history || [];
        let stoleNow = false;
        if (!seenHist.current) seenHist.current = new Set(hist.map(h => h.id));
        else {
            for (const h of hist) {
                if (seenHist.current.has(h.id)) continue;
                seenHist.current.add(h.id);
                if (h.type === 'steal') {
                    if (h.thief === user?.id) { stoleNow = true; playSound('coin', { haptic: false }); }
                    else if (h.victim === user?.id) playSound('hit', { shakeScreen: false });
                }
            }
            if (seenHist.current.size > 200) seenHist.current = new Set(hist.map(h => h.id));
        }

        if (prev) {
            // newly claimed tiles → soft ring
            const newClaims = [];
            const pg = prev.grid || [];
            for (let r = 0; r < GRID; r++) for (let c = 0; c < GRID; c++) {
                const o = grid[r]?.[c];
                if (o && o !== pg[r]?.[c]) newClaims.push({ r, c, color: colorOf(gs.colors?.[o]), k: `${r}-${c}-${o}-${Date.now()}` });
            }
            if (newClaims.length && newClaims.length < 12) {
                setClaims(cs => [...cs.slice(-16), ...newClaims]);
                const keys = newClaims.map(n => n.k);
                setTimeout(() => setClaims(cs => cs.filter(x => !keys.includes(x.k))), 600);
            }
            // my claim sound
            const ps = prev.scores?.[user?.id] || 0, ns = gs.scores?.[user?.id] || 0;
            if (ns > ps && !stoleNow) playSound('pop', { haptic: false });

            // trails
            setTrails(tr => {
                const next = { ...tr };
                for (const p of players) {
                    const a = prev.positions?.[p.id], b = gs.positions?.[p.id];
                    if (a && b && (a.r !== b.r || a.c !== b.c)) {
                        next[p.id] = [{ r: a.r, c: a.c, k: Date.now() + Math.random() }, ...(next[p.id] || [])].slice(0, 5);
                    }
                }
                return next;
            });

            if (prev.status !== 'playing' && gs.status === 'playing') { playSound('boost', { shakeScreen: false }); setTrails({}); }
            if (gs.status === 'playing' && gs.timeLeft !== prev.timeLeft && gs.timeLeft <= 5 && gs.timeLeft > 0) playSound('tick', { haptic: false });
            if (prev.status !== 'finished' && gs.status === 'finished') {
                if (gs.winner === user?.id) { playSound('win'); setVfx(v => v + 1); } else playSound('lose');
            }
        }
        prevRef.current = gs;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [gameState]);

    // trails fade out on their own
    useEffect(() => {
        const id = setInterval(() => setTrails(tr => {
            const now = Date.now(); let changed = false; const next = {};
            for (const [k, v] of Object.entries(tr)) { const f = v.filter(x => now - x.k < 900); if (f.length !== v.length) changed = true; next[k] = f; }
            return changed ? next : tr;
        }), 200);
        return () => clearInterval(id);
    }, []);

    // ---------- movement: joystick / keys repeat every 130ms ----------
    const stepTo = (dr, dc) => {
        const { status: st, roomCode: rc, userId, socket: sk, amIPlaying: ap } = ctxRef.current;
        if (st !== 'playing' || !ap || !posRef.current || (!dr && !dc)) return false;
        const r = posRef.current.r + dr, c = posRef.current.c + dc;
        if (r < 0 || r >= GRID || c < 0 || c >= GRID) return false;
        sk?.emit('moveTerritory', { roomCode: rc, userId, r, c });
        posRef.current = { r, c };
        lastSendRef.current = Date.now();
        return true;
    };

    useEffect(() => {
        const map = { arrowup: 'u', w: 'u', arrowdown: 'd', s: 'd', arrowleft: 'l', a: 'l', arrowright: 'r', d: 'r' };
        let lastStep = 0;
        const dirNow = () => {
            const k = keysRef.current, j = joyRef.current;
            let dc = (k.r ? 1 : 0) - (k.l ? 1 : 0), dr = (k.d ? 1 : 0) - (k.u ? 1 : 0);
            if (!dc && !dr && Math.hypot(j.x, j.y) > 0.4) {
                const a = Math.atan2(j.y, j.x);
                const oct = Math.round(a / (Math.PI / 4));
                dc = Math.round(Math.cos(oct * Math.PI / 4));
                dr = Math.round(Math.sin(oct * Math.PI / 4));
            }
            return { dr, dc };
        };
        const kd = (e) => {
            const k = map[e.key?.toLowerCase()];
            if (!k) return;
            e.preventDefault();
            if (!keysRef.current[k]) { keysRef.current[k] = true; const { dr, dc } = dirNow(); if (stepTo(dr, dc)) lastStep = performance.now(); }
        };
        const ku = (e) => { const k = map[e.key?.toLowerCase()]; if (k) keysRef.current[k] = false; };
        window.addEventListener('keydown', kd);
        window.addEventListener('keyup', ku);
        let raf;
        const loop = (t) => {
            if (t - lastStep > 135) {
                const { dr, dc } = dirNow();
                if ((dr || dc) && stepTo(dr, dc)) lastStep = t;
            }
            raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
        return () => { cancelAnimationFrame(raf); window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); };
    }, []);

    // swipe on board = one step
    const swipe = useRef(null);
    const onBoardDown = (e) => { swipe.current = { x: e.clientX, y: e.clientY }; };
    const onBoardUp = (e) => {
        const s = swipe.current; swipe.current = null;
        if (!s) return;
        const dx = e.clientX - s.x, dy = e.clientY - s.y;
        if (Math.hypot(dx, dy) < 24) return;
        const a = Math.atan2(dy, dx), oct = Math.round(a / (Math.PI / 4));
        stepTo(Math.round(Math.sin(oct * Math.PI / 4)), Math.round(Math.cos(oct * Math.PI / 4)));
    };

    const leaveRoom = () => { setRoomCode(null); setGameType(null); navigate('/'); };
    const startGame = () => { if (isHost && status === 'waiting') socket.emit('startGame', { roomCode, userId: user.id }); };
    const restartGame = () => socket.emit('restartGame', { roomCode, userId: user.id });
    const copyCode = async () => {
        try { await navigator.clipboard.writeText(roomCode); }
        catch {
            const ta = document.createElement('textarea'); ta.value = roomCode; document.body.appendChild(ta); ta.select();
            try { document.execCommand('copy'); } catch { /* */ }
            ta.remove();
        }
        setCopied(true); setTimeout(() => setCopied(false), 1500);
    };

    const sorted = [...players].sort((a, b) => (gs.scores?.[b.id] || 0) - (gs.scores?.[a.id] || 0));
    const claimed = sorted.reduce((s, p) => s + (gs.scores?.[p.id] || 0), 0);
    const tl = Math.max(0, gs.timeLeft ?? 60);
    const timeStr = `${Math.floor(tl / 60)}:${String(tl % 60).padStart(2, '0')}`;
    const low = status === 'playing' && tl <= 10;
    const winner = players.find(p => p.id === gs.winner);
    const leader = sorted[0];
    const myPct = Math.round(((gs.scores?.[user?.id] || 0) / TOTAL) * 100);

    const chipRows = Math.ceil(Math.min(8, Math.max(1, players.length)) / 2);
    const boardPx = Math.max(220, Math.min(vp.w - 32, vp.h - 340 - chipRows * 46, 480));
    const cell = boardPx / GRID;
    const joySize = Math.max(112, Math.min(136, vp.w * 0.33));

    let statusLine;
    if (status === 'waiting') statusLine = players.length < 2 ? `Share code ${roomCode} to invite friends` : (isHost ? 'Everyone in? Tap Start battle' : 'Waiting for host to start…');
    else if (status === 'playing') statusLine = !amIPlaying ? 'Watching the battle' : leader && leader.id === user?.id && (gs.scores?.[leader.id] || 0) > 0 ? `You're leading with ${myPct}% — keep painting!` : 'Walk over tiles to paint them your colour';
    else statusLine = 'Time up!';

    return (
        <div className="fixed inset-0 overflow-hidden text-white select-none flex flex-col items-center bg-[radial-gradient(ellipse_at_top,#2a2f7a_0%,#141a46_50%,#080a20_100%)] pb-[max(env(safe-area-inset-bottom),10px)]"
            style={{ touchAction: 'none' }}>
            <style>{`
                @keyframes twClaim { 0% { transform: scale(0.5); opacity: .85 } 100% { transform: scale(1.5); opacity: 0 } }
                .tw-claim { animation: twClaim 560ms ease-out forwards; }
                @keyframes twBreathe { 0%,100% { box-shadow: 0 0 0 0 var(--tw-glow) } 50% { box-shadow: 0 0 14px 1px var(--tw-glow) } }
                .tw-breathe { animation: twBreathe 2.2s ease-in-out infinite; }
                @keyframes twBob { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-2px) } }
                .tw-bob { animation: twBob 1.6s ease-in-out infinite; }
            `}</style>
            <EmojiOverlay />
            <VFXOverlay type="victory" trigger={vfx} message="VICTORY" />

            {/* Header */}
            <header className="w-full max-w-xl flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2">
                <button onClick={leaveRoom} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Leave"><ArrowLeft size={20} /></button>
                <div className="min-w-0">
                    <div className="font-display font-extrabold text-lg leading-none">Territory War</div>
                    <button onClick={copyCode} className="mt-1 flex items-center gap-1 text-xs text-indigo-200/90 font-mono tracking-[0.25em]">
                        {roomCode}{copied ? <Check size={11} /> : <Copy size={11} className="opacity-70" />}
                    </button>
                </div>
                <div className="flex-1 flex justify-center">
                    <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full border font-display font-extrabold tabular-nums text-base ${low ? 'bg-rose-500/20 border-rose-300/40 text-rose-100' : 'bg-black/30 border-white/15'}`}>
                        <Clock size={14} className={low ? 'text-rose-300' : 'text-indigo-300'} />{timeStr}
                    </div>
                </div>
                <VoiceChat />
            </header>

            {/* Territory split bar + player chips */}
            <div className="px-3" style={{ width: Math.min(vp.w, boardPx + 24) }}>
                <div className="h-3 w-full rounded-full overflow-hidden flex bg-white/10 border border-white/10 shadow-inner">
                    {sorted.map(p => {
                        const pct = ((gs.scores?.[p.id] || 0) / TOTAL) * 100;
                        const col = colorOf(gs.colors?.[p.id]);
                        return pct > 0 ? <div key={p.id} className="h-full transition-[width] duration-300" style={{ width: `${pct}%`, background: `linear-gradient(180deg, ${mix(col, 0.35)}, ${col} 55%, ${mix(col, -0.3)})` }} /> : null;
                    })}
                </div>
                <div className="flex justify-between text-[10px] text-white/50 font-semibold mt-0.5 px-0.5">
                    <span>Land owned</span><span>{Math.round(((TOTAL - claimed) / TOTAL) * 100)}% unclaimed</span>
                </div>
                <div className="grid grid-cols-2 gap-1.5 mt-1">
                    {sorted.slice(0, 8).map(p => {
                        const col = colorOf(gs.colors?.[p.id]);
                        const pct = Math.round(((gs.scores?.[p.id] || 0) / TOTAL) * 100);
                        const lead = status === 'playing' && leader?.id === p.id && (gs.scores?.[p.id] || 0) > 0;
                        return (
                            <div key={p.id} className={`flex items-center gap-2 rounded-xl px-2 py-1.5 border ${p.id === user?.id ? 'bg-white/15 border-white/25' : 'bg-white/5 border-white/10'} ${lead ? 'tw-breathe' : ''}`}
                                style={{ '--tw-glow': `${col}88` }}>
                                <span className="w-7 h-7 shrink-0 rounded-full grid place-items-center text-xs font-extrabold border-2 border-white/80"
                                    style={{ background: `radial-gradient(circle at 35% 30%, ${mix(col, 0.5)}, ${col} 50%, ${mix(col, -0.4)})` }}>{initialOf(p)}</span>
                                <div className="min-w-0 flex-1">
                                    <div className="flex items-center justify-between gap-1">
                                        <span className="text-xs font-semibold truncate">{p.id === user?.id ? 'You' : p.name}</span>
                                        <span className="text-xs font-display font-extrabold tabular-nums">{pct}%</span>
                                    </div>
                                    <div className="h-1.5 mt-0.5 rounded-full bg-black/30 overflow-hidden">
                                        <div className="h-full rounded-full transition-[width] duration-300" style={{ width: `${Math.max(pct, 0)}%`, background: col }} />
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>

            {/* Board */}
            <div className="flex-1 min-h-0 w-full flex flex-col items-center justify-center">
                <div className="relative">
                <div style={{ perspective: 900 }}>
                    <div className="relative" style={{ transform: `rotateX(${TILT}deg)`, transformStyle: 'preserve-3d', transformOrigin: '50% 60%' }}>
                        {/* board slab */}
                        <div className="absolute rounded-[18px]" style={{ inset: -8, top: -8, bottom: -16, background: 'linear-gradient(180deg,#3b3f8f,#1c1f55)', boxShadow: '0 30px 40px -14px rgba(0,0,0,0.85), inset 0 2px 0 rgba(255,255,255,0.2)' }} />
                        <div className="absolute rounded-[14px] bg-gradient-to-br from-indigo-200/60 via-indigo-400/30 to-indigo-900/40" style={{ inset: -4 }} />
                        <div className="relative rounded-xl overflow-visible" style={{ width: boardPx, height: boardPx, touchAction: 'none', transformStyle: 'preserve-3d' }}
                            onPointerDown={onBoardDown} onPointerUp={onBoardUp} data-fx="off">
                            <svg viewBox={`0 0 ${GRID} ${GRID}`} width={boardPx} height={boardPx} className="absolute inset-0 rounded-xl" style={{ background: '#12163d' }}>
                                <defs>
                                    {Object.entries(PALETTE).map(([k, hex]) => (
                                        <linearGradient key={k} id={`tw-top-${k}`} x1="0" y1="0" x2="1" y2="1">
                                            <stop offset="0" stopColor={mix(hex, 0.35)} />
                                            <stop offset="1" stopColor={mix(hex, -0.12)} />
                                        </linearGradient>
                                    ))}
                                    <linearGradient id="tw-top-empty" x1="0" y1="0" x2="1" y2="1">
                                        <stop offset="0" stopColor="#3a4184" />
                                        <stop offset="1" stopColor="#272c66" />
                                    </linearGradient>
                                </defs>
                                {grid.map((row, r) => row.map((owner, c) => {
                                    const key = owner ? (gs.colors?.[owner] || 'gray') : null;
                                    const hex = key ? colorOf(key) : null;
                                    const lift = owner ? 0.1 : 0.06;
                                    return (
                                        <g key={`${r}-${c}`}>
                                            <rect x={c + 0.06} y={r + 0.1} width="0.88" height="0.86" rx="0.14" fill={hex ? mix(hex, -0.55) : '#161a45'} />
                                            <rect x={c + 0.06} y={r + 0.1 - lift} width="0.88" height="0.82" rx="0.14"
                                                fill={key ? `url(#tw-top-${PALETTE[key] ? key : 'gray'})` : 'url(#tw-top-empty)'} />
                                            {owner
                                                ? <rect x={c + 0.16} y={r + 0.06} width="0.4" height="0.12" rx="0.06" fill="#fff" opacity="0.35" />
                                                : <rect x={c + 0.12} y={r + 0.08} width="0.76" height="0.05" rx="0.03" fill="#fff" opacity="0.07" />}
                                        </g>
                                    );
                                }))}
                                {/* trails */}
                                {Object.entries(trails).map(([pid, list]) => list.map((t, i) => (
                                    <rect key={`${pid}-${t.k}`} x={t.c + 0.22} y={t.r + 0.18} width="0.56" height="0.56" rx="0.28"
                                        fill={colorOf(gs.colors?.[pid])} opacity={0.5 - i * 0.09} />
                                )))}
                            </svg>

                            {/* claim rings */}
                            {claims.map(cl => (
                                <div key={cl.k} className="absolute pointer-events-none tw-claim rounded-lg"
                                    style={{ left: cl.c * cell, top: cl.r * cell, width: cell, height: cell, border: `2px solid ${cl.color}`, boxShadow: `0 0 10px ${cl.color}` }} />
                            ))}

                            {/* pawns */}
                            {players.map(p => {
                                const pos = positions[p.id];
                                if (!pos) return null;
                                const col = colorOf(gs.colors?.[p.id]);
                                const isMe = p.id === user?.id;
                                const pw = cell * 0.86;
                                return (
                                    <div key={p.id} className="absolute pointer-events-none"
                                        style={{ left: (pos.c + 0.5) * cell, top: (pos.r + 0.62) * cell, transition: 'left 120ms ease-out, top 120ms ease-out', transformStyle: 'preserve-3d', zIndex: 10 + pos.r }}>
                                        <div className="absolute rounded-full" style={{ width: pw * 0.9, height: pw * 0.5, left: -pw * 0.45, top: -pw * 0.25, background: 'radial-gradient(ellipse, rgba(0,0,0,0.55), rgba(0,0,0,0) 70%)' }} />
                                        <div className="absolute" style={{ left: -pw / 2, bottom: 0, transformOrigin: '50% 100%', transform: `rotateX(${-TILT}deg)` }}>
                                            <div className={isMe ? 'tw-bob' : ''} style={{ filter: `drop-shadow(0 0 ${isMe ? 6 : 3}px ${col})` }}>
                                                <Pawn color={col} size={pw} isMe={isMe} />
                                            </div>
                                            {isMe && (
                                                <div className="absolute left-1/2 -translate-x-1/2 -top-4 px-1.5 rounded-full bg-white text-[9px] font-extrabold text-slate-900 shadow whitespace-nowrap">YOU</div>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}

                        </div>
                    </div>
                </div>
                    {/* lobby */}
                    {status === 'waiting' && (
                        <div className="absolute -inset-2 z-40 grid place-items-center rounded-2xl bg-[#0b0e2a]/80 backdrop-blur-[2px]">
                            <div className="text-center px-4">
                                <div className="font-display font-extrabold text-2xl">Paint the map</div>
                                <div className="text-xs text-indigo-100/70 mt-0.5">Most land when time runs out wins.</div>
                                <div className="mt-3 text-[11px] uppercase tracking-[0.2em] text-indigo-200/70 font-bold">Room code</div>
                                <button onClick={copyCode} className="mt-1 mx-auto flex items-center gap-2 px-4 py-2 rounded-2xl bg-black/35 border border-white/15">
                                    <span className="font-mono font-extrabold text-3xl tracking-[0.25em]">{roomCode}</span>
                                    {copied ? <Check size={18} className="text-emerald-300" /> : <Copy size={18} className="text-white/70" />}
                                </button>
                                <div className="mt-2 text-xs text-white/60 flex items-center justify-center gap-1"><Users size={12} /> {players.length} / 8 players</div>
                                {isHost ? (
                                    <button onClick={startGame} className="btn-primary mt-3 px-8 text-lg" style={{ background: 'linear-gradient(135deg,#818cf8,#4f46e5)' }}>Start battle</button>
                                ) : (
                                    <div className="mt-3 text-indigo-100 font-semibold">Waiting for host…</div>
                                )}
                            </div>
                        </div>
                    )}
                </div>
                <div className={`mt-5 text-sm font-bold text-center px-4 ${status === 'playing' ? 'text-indigo-100' : 'text-white/70'}`}>{statusLine}</div>
            </div>

            {/* Controls */}
            {status === 'playing' && amIPlaying && (
                <div className="w-full max-w-xl flex items-end justify-between px-4 pt-1">
                    <Joystick size={joySize} vecRef={joyRef} accent={myColor} />
                    <div className="flex flex-col items-center gap-1 mb-2">
                        <div className="relative w-[84px] h-[84px] rounded-full grid place-items-center"
                            style={{ background: `conic-gradient(${myColor} ${myPct * 3.6}deg, rgba(255,255,255,0.1) 0deg)`, boxShadow: `0 0 18px ${myColor}55` }}>
                            <div className="w-[68px] h-[68px] rounded-full bg-[#141a46] grid place-items-center border border-white/10">
                                <div className="text-center leading-none">
                                    <div className="font-display font-extrabold text-xl tabular-nums">{myPct}%</div>
                                    <div className="text-[9px] uppercase tracking-wider text-white/55 font-bold mt-0.5">your land</div>
                                </div>
                            </div>
                        </div>
                        <div className="text-[10px] text-white/45 font-semibold">Hold stick · swipe board</div>
                    </div>
                </div>
            )}

            {/* Game over */}
            <AnimatePresence>
                {status === 'finished' && (
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                        className="fixed inset-0 z-50 grid place-items-center p-4 bg-black/70 backdrop-blur-sm">
                        <motion.div initial={{ scale: 0.92, y: 20 }} animate={{ scale: 1, y: 0 }}
                            className="w-full max-w-[360px] rounded-[28px] p-5 text-center bg-gradient-to-b from-[#2b3180] to-[#0d1031] border border-indigo-200/20 shadow-[0_30px_70px_-20px_rgba(0,0,0,0.95)]">
                            <Trophy size={44} className="mx-auto text-amber-300 drop-shadow-[0_0_14px_rgba(251,191,36,0.6)]" />
                            <div className="mt-2 font-display font-extrabold text-3xl">
                                {gs.winner === user?.id ? 'You won! 🎉' : winner ? `${winner.name} wins` : 'Time up!'}
                            </div>
                            <div className="text-sm text-indigo-100/70">
                                {winner ? `${Math.round(((gs.scores?.[winner.id] || 0) / TOTAL) * 100)}% of the map captured` : 'The map is split'}
                            </div>
                            <div className="mt-4 space-y-1.5 max-h-[38vh] overflow-y-auto no-scrollbar">
                                {sorted.map((p, i) => {
                                    const col = colorOf(gs.colors?.[p.id]);
                                    const sc = gs.scores?.[p.id] || 0;
                                    return (
                                        <div key={p.id} className={`flex items-center gap-2.5 px-3 py-2 rounded-2xl border ${p.id === user?.id ? 'bg-indigo-400/15 border-indigo-300/40' : 'bg-white/5 border-white/10'}`}>
                                            <span className="w-5 font-extrabold text-white/60 tabular-nums">{i === 0 ? '👑' : i + 1}</span>
                                            <span className="w-7 h-7 rounded-full grid place-items-center text-xs font-extrabold" style={{ background: col }}>{initialOf(p)}</span>
                                            <span className="flex-1 text-left font-semibold truncate">{p.id === user?.id ? 'You' : p.name}</span>
                                            <span className="text-xs text-white/60 tabular-nums">{sc} tiles</span>
                                            <span className="w-11 text-right font-display font-extrabold tabular-nums">{Math.round((sc / TOTAL) * 100)}%</span>
                                        </div>
                                    );
                                })}
                            </div>
                            <div className="mt-4 flex gap-2">
                                {isHost ? (
                                    <button onClick={restartGame} className="btn-primary flex-1" style={{ background: 'linear-gradient(135deg,#818cf8,#4f46e5)' }}><RotateCcw size={18} /> Play again</button>
                                ) : (
                                    <div className="flex-1 py-3 rounded-2xl bg-white/5 border border-white/10 text-white/70 font-semibold">Waiting for host…</div>
                                )}
                                <button onClick={leaveRoom} className="px-4 rounded-2xl bg-white/10 border border-white/15 font-semibold">Leave</button>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}
