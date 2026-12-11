import React, { useContext, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, HelpCircle, RotateCcw, Home as HomeIcon, Gift, Crown, Minus, Plus } from 'lucide-react';
import { AppContext } from '../context/AppContext';
import { CardDefs, PlayingCard, CardBack } from './rummy/Cards';
import { rsfx } from './rummy/sfx';
import { playSound } from '../utils/audio';
import { popText, burst, ringBurst, flyCoins } from '../utils/rush';
import { reportGame } from '../utils/rewards';
import { recordOutcome, adaptiveSkill } from '../utils/difficulty';
import PortraitAvatar, { AVATAR_IDS } from '../components/Avatar';
import { newRound, play, next, botBet, minBet, maxBet, canBet, odds, gap, MAX_LAPS } from './moodu/engine';

// Moodu Mukkalu: the pool game. Two open cards, bet that the third falls between them.
// Played against three computer players with free play chips.
const PATH = '/moodu';
const CHIPS_KEY = 'sv_moodu_chips';
const SEEN_KEY = 'sv_seen_moodu2';
const START = 1000;
const TABLES = [
    { boot: 10, name: 'Chai Table', min: 0, tone: '#34d399' },
    { boot: 50, name: 'Biryani Table', min: 1000, tone: '#fbbf24' },
    { boot: 200, name: 'Royal Table', min: 4000, tone: '#f472b6' },
];
const BOTS = [
    { id: 'b1', name: 'Ravi', avatar: 'a4' },
    { id: 'b2', name: 'Priya', avatar: 'a9' },
    { id: 'b3', name: 'Kiran', avatar: 'a6' },
];
// seat 0 is you (bottom); the others sit left, top, right
const SEAT_POS = [
    { left: '50%', top: '90%' },
    { left: '12%', top: '50%' },
    { left: '50%', top: '9%' },
    { left: '88%', top: '50%' },
];
const REVEAL_MS = 1400;

const readChips = () => {
    try {
        const v = Number(localStorage.getItem(CHIPS_KEY));
        return Number.isFinite(v) && v > 0 ? Math.floor(v) : START;
    } catch { return START; }
};
const writeChips = (v) => { try { localStorage.setItem(CHIPS_KEY, String(Math.max(0, Math.floor(v)))); } catch { /* storage blocked */ } };
const fmt = (n) => Number(n).toLocaleString('en-IN');
const centerOf = (el) => {
    if (!el) return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
};
const rankWord = (r) => (r === 1 ? 'A' : r === 11 ? 'J' : r === 12 ? 'Q' : r === 13 ? 'K' : String(r));
const needText = (pair) => {
    const lo = Math.min(pair[0].r, pair[1].r) + 1;
    const hi = Math.max(pair[0].r, pair[1].r) - 1;
    return lo === hi ? `needs a ${rankWord(lo)}` : `needs ${rankWord(lo)} to ${rankWord(hi)}`;
};

function ChipStack({ amount, size = 18 }) {
    const n = Math.max(1, Math.min(7, Math.ceil(Math.log10(Math.max(10, amount)) * 1.7)));
    const colors = ['#e11d48', '#2563eb', '#16a34a', '#f59e0b', '#7c3aed', '#0891b2', '#db2777'];
    const h = size + n * 3 + 2;
    return (
        <svg width={size + 4} height={h} viewBox={`0 0 ${size + 4} ${h}`} aria-hidden>
            {Array.from({ length: n }).map((_, i) => {
                const cy = size + n * 3 - i * 3 - size / 2 + 1;
                return (
                    <g key={i}>
                        <ellipse cx={size / 2 + 2} cy={cy + 2} rx={size / 2} ry={size / 3.2} fill="#000" opacity="0.25" />
                        <ellipse cx={size / 2 + 2} cy={cy} rx={size / 2} ry={size / 3.2} fill={colors[i % colors.length]} stroke="#fff7d6" strokeWidth="1" />
                        <ellipse cx={size / 2 + 2} cy={cy} rx={size / 3.4} ry={size / 5.4} fill="none" stroke="#fff7d6" strokeDasharray="2 2" strokeWidth="1" opacity="0.8" />
                    </g>
                );
            })}
        </svg>
    );
}

function Seat({ p, i, active, winner, seatRef, bubble }) {
    const pos = SEAT_POS[i];
    const me = i === 0;
    return (
        <div ref={seatRef} className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center" style={{ left: pos.left, top: pos.top, zIndex: 10 }}>
            <div className="relative">
                {active && <span className="absolute -inset-1.5 rounded-full border-2 border-amber-300 animate-pulse shadow-[0_0_18px_rgba(251,191,36,0.75)]" />}
                {winner && <Crown size={18} className="absolute -top-4 left-1/2 -translate-x-1/2 text-amber-300 drop-shadow" fill="currentColor" />}
                <PortraitAvatar id={p.avatar} size={me ? 40 : 44} />
            </div>
            <div className="mt-1 px-2 py-0.5 rounded-lg bg-black/55 border border-white/10 text-center leading-tight min-w-[62px]">
                <div className="text-[11px] font-bold truncate max-w-[80px]">{p.name}</div>
                <div className="text-[10.5px] font-black text-amber-300 tabular-nums">{fmt(p.chips)}</div>
            </div>
            <AnimatePresence>
                {bubble && (
                    <motion.div key={bubble.key} initial={{ opacity: 0, y: 6, scale: 0.8 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0 }}
                        className={`absolute top-[calc(100%+3px)] left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full text-[10.5px] font-black whitespace-nowrap shadow-lg ${bubble.tone}`}>
                        {bubble.text}
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}

function bubbleFor(h) {
    if (!h) return null;
    const key = `${h.i}-${h.pair[0].id}-${h.third.id}`;
    if (h.outcome === 'pass') return { key, text: 'Pass', tone: 'bg-slate-700/90 text-slate-200' };
    if (h.outcome === 'between') return { key, text: `Won +${fmt(h.delta)}`, tone: 'bg-emerald-400 text-emerald-950' };
    if (h.outcome === 'post') return { key, text: `Post −${fmt(-h.delta)}`, tone: 'bg-rose-500 text-white' };
    return { key, text: `Lost −${fmt(-h.delta)}`, tone: 'bg-rose-400/90 text-rose-950' };
}

export default function Moodu() {
    const navigate = useNavigate();
    const ctx = useContext(AppContext) || {};
    const user = ctx.user || null;
    const myName = user?.name ? String(user.name).split(' ')[0].slice(0, 12) : 'You';
    const myAvatar = AVATAR_IDS.includes(user?.avatar) ? user.avatar : 'a1';

    const [chips, setChips] = useState(readChips);
    const [table, setTable] = useState(null);
    const [st, setSt] = useState(null);
    const [bet, setBet] = useState(0);
    const [howOpen, setHowOpen] = useState(() => { try { return !localStorage.getItem(SEEN_KEY); } catch { return false; } });
    const [thinking, setThinking] = useState(false);
    const botStacks = useRef([START, START, START]);
    const starter = useRef(0);
    const seatRefs = useRef([]);
    const poolRef = useRef(null);
    const finishedRef = useRef(null);
    const revealedRef = useRef(null);

    const closeHow = () => {
        setHowOpen(false);
        try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* ignore */ }
    };

    function deal(tIdx = table, myChips = chips) {
        const t = TABLES[tIdx];
        if (myChips < t.boot) return;
        botStacks.current = botStacks.current.map((c) => (c < t.boot * 6 ? START + t.boot * 20 : c));
        const seats = [
            { id: 'me', name: myName, avatar: myAvatar, bot: false, chips: myChips },
            ...BOTS.map((b, k) => ({ ...b, bot: true, chips: botStacks.current[k] })),
        ];
        starter.current = (starter.current + 1) % 4;
        finishedRef.current = null;
        const s = newRound(seats, { boot: t.boot, starter: starter.current });
        setSt(s);
        setBet(minBet(s));
        rsfx('deal');
        setTimeout(() => {
            rsfx('coin');
            for (let k = 0; k < 4; k++) flyCoins(centerOf(seatRefs.current[k]), centerOf(poolRef.current), 3);
        }, 300);
    }

    function startTable(tIdx) {
        setTable(tIdx);
        deal(tIdx);
    }

    function myPlay(amount) {
        if (!st || st.phase !== 'bet' || st.turn !== 0) return;
        if (amount > 0) {
            rsfx('coin');
            flyCoins(centerOf(seatRefs.current[0]), centerOf(poolRef.current), Math.min(10, 3 + Math.round((amount / Math.max(1, st.pool)) * 8)));
        } else rsfx('move');
        setSt(play(st, amount));
    }

    // computer players bet after a short, human-feeling pause
    useEffect(() => {
        if (!st || st.phase !== 'bet' || st.turn === 0) return undefined;
        const skill = 0.45 + adaptiveSkill(PATH) * 0.5;
        const t1 = setTimeout(() => setThinking(true), 100);
        const t2 = setTimeout(() => {
            setThinking(false);
            setSt((cur) => {
                if (!cur || cur.phase !== 'bet' || cur.turn === 0) return cur;
                const amt = botBet(cur, { skill });
                if (amt > 0) {
                    rsfx('coin');
                    flyCoins(centerOf(seatRefs.current[cur.turn]), centerOf(poolRef.current), 5);
                } else rsfx('move');
                return play(cur, amt);
            });
        }, 900 + ((st.turnsTaken * 337) % 800));
        return () => { clearTimeout(t1); clearTimeout(t2); };
    }, [st]);

    // reveal: effects for the third card, then move on
    useEffect(() => {
        if (!st || st.phase !== 'reveal' || revealedRef.current === st) return undefined;
        revealedRef.current = st;
        const h = st.history[st.history.length - 1];
        const mine = h.i === 0;
        const t1 = setTimeout(() => {
            rsfx('draw');
            const seat = centerOf(seatRefs.current[h.i]);
            if (h.outcome === 'between') {
                flyCoins(centerOf(poolRef.current), seat, 8);
                if (mine) {
                    playSound('combo', { shakeScreen: false });
                    burst(seat.x, seat.y - 40, { count: 24, spread: 130 });
                    popText(`BETWEEN! +${fmt(h.delta)}`, { y: window.innerHeight * 0.3, size: 32, tone: 'gold' });
                }
            } else if (h.outcome === 'post' && mine) {
                playSound('error');
                popText(`POST! −${fmt(-h.delta)}`, { y: window.innerHeight * 0.3, size: 30, tone: 'red' });
            } else if (h.outcome === 'outside' && mine) {
                playSound('error', { shakeScreen: false });
                popText('MISSED', { y: window.innerHeight * 0.3, size: 26, tone: 'red' });
            }
        }, 450);
        const t2 = setTimeout(() => {
            setSt((cur) => {
                if (cur !== st) return cur;
                const n = next(cur);
                if (n.phase === 'bet') setBet(minBet(n));
                return n;
            });
        }, REVEAL_MS + (h.outcome === 'pass' ? -500 : 300));
        return () => { clearTimeout(t1); clearTimeout(t2); };
    }, [st]);

    // round over: save stacks and report once
    useEffect(() => {
        if (!st || st.phase !== 'over' || finishedRef.current === st) return undefined;
        finishedRef.current = st;
        const mine = st.players[0].chips;
        writeChips(mine);
        botStacks.current = st.players.slice(1).map((p) => p.chips);
        const won = st.players[0].net > 0;
        const t = setTimeout(() => {
            setChips(mine);
            if (won) {
                const c = centerOf(seatRefs.current[0]);
                playSound('win');
                ringBurst(c.x, c.y, { color: '#fbbf24', size: 70, scale: 3.2 });
            } else playSound('lose', { shakeScreen: false });
            recordOutcome(PATH, won ? 'win' : 'lose');
            reportGame(won ? 'win' : 'lose', { path: PATH, bonus: won ? Math.min(40, Math.round(st.players[0].net / st.boot) * 2) : 0 });
        }, 300);
        return () => clearTimeout(t);
    }, [st]);

    const t = table !== null ? TABLES[table] : null;

    // ------------------------------------------------------------------ lobby
    if (!st) {
        return (
            <div className="min-h-screen flex flex-col text-white bg-[radial-gradient(ellipse_at_top,#14532d_0%,#052e16_45%,#020a05_100%)] pb-[max(env(safe-area-inset-bottom),16px)]">
                <CardDefs />
                <header className="flex items-center gap-2 px-4 pt-[max(env(safe-area-inset-top),12px)] pb-3">
                    <button onClick={() => navigate('/')} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Back"><ArrowLeft size={20} /></button>
                    <div className="flex-1 min-w-0">
                        <h1 className="font-display font-extrabold text-xl leading-none">Moodu Mukkalu</h1>
                        <div className="text-[11px] font-bold text-emerald-200/75 mt-0.5">2 cards · bet on the third · play chips only</div>
                    </div>
                    <button onClick={() => setHowOpen(true)} className="w-10 h-10 rounded-xl grid place-items-center bg-white/10 border border-white/15" aria-label="How to play"><HelpCircle size={18} /></button>
                </header>
                <main className="flex-1 max-w-md w-full mx-auto px-4 space-y-4">
                    <div className="rounded-3xl p-5 bg-gradient-to-br from-amber-300/20 to-amber-600/5 border border-amber-200/25 flex items-center gap-4">
                        <ChipStack amount={chips} size={30} />
                        <div className="flex-1">
                            <div className="text-[11px] font-black tracking-[0.2em] text-amber-200/80">YOUR CHIPS</div>
                            <div className="font-display font-black text-3xl text-amber-200 tabular-nums">{fmt(chips)}</div>
                        </div>
                        {chips < 10 && (
                            <button onClick={() => { setChips(START); writeChips(START); playSound('coin'); }} className="px-3 py-2 rounded-xl bg-amber-300 text-amber-950 font-black text-sm flex items-center gap-1"><Gift size={15} /> Free 1,000</button>
                        )}
                    </div>
                    <div className="text-[11px] font-black uppercase tracking-[0.2em] text-emerald-200/75">Pick a table</div>
                    {TABLES.map((tb, k) => {
                        const need = Math.max(tb.min, tb.boot);
                        const locked = chips < need;
                        return (
                            <button key={tb.name} onClick={() => !locked && startTable(k)} disabled={locked}
                                className={`w-full rounded-3xl p-4 flex items-center gap-4 text-left border transition-transform active:scale-[0.98] ${locked ? 'bg-white/[0.03] border-white/10 opacity-50' : 'bg-white/[0.07] border-white/15 hover:bg-white/[0.11]'}`}>
                                <div className="w-14 h-14 rounded-2xl grid place-items-center" style={{ background: `radial-gradient(circle at 35% 30%, ${tb.tone}, #052e16)` }}><ChipStack amount={tb.boot * 10} size={22} /></div>
                                <div className="flex-1">
                                    <div className="font-display font-extrabold text-lg">{tb.name}</div>
                                    <div className="text-[12px] text-emerald-100/70">Boot {fmt(tb.boot)} each into the pool</div>
                                </div>
                                <div className="text-[11px] font-black text-amber-200">{locked ? `Need ${fmt(need)}` : 'PLAY'}</div>
                            </button>
                        );
                    })}
                    <p className="text-center text-[11px] text-emerald-100/50">Practice game with free play chips. No real money, nothing to buy.</p>
                </main>
                <HowTo open={howOpen} onClose={closeHow} />
            </div>
        );
    }

    // ------------------------------------------------------------------ table
    const cur = st.players[st.turn];
    const myTurn = st.phase === 'bet' && st.turn === 0;
    const over = st.phase === 'over';
    const lastByPlayer = {};
    for (const h of st.history.slice(-4)) lastByPlayer[h.i] = h;
    const lo = minBet(st), hi = maxBet(st);
    const betOk = myTurn && canBet(st);
    const clampBet = (v) => Math.max(lo, Math.min(hi, Math.round(v / t.boot) * t.boot || lo));
    const o = st.pair ? odds(st.pair, st.deck) : null;
    const lap = Math.min(MAX_LAPS, Math.floor(st.turnsTaken / 4) + 1);
    const refill = chips < t.boot;

    return (
        <div className="min-h-screen flex flex-col text-white bg-[radial-gradient(ellipse_at_center,#1f2937_0%,#0b1220_60%,#03060c_100%)] pb-[max(env(safe-area-inset-bottom),12px)] overflow-hidden">
            <CardDefs />
            <header className="flex items-center gap-2 px-4 pt-[max(env(safe-area-inset-top),10px)] pb-2 relative z-30">
                <button onClick={() => { setSt(null); setChips(readChips()); }} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Leave table"><ArrowLeft size={20} /></button>
                <div className="flex-1 min-w-0">
                    <h1 className="font-display font-extrabold text-lg leading-none">{t.name}</h1>
                    <div className="text-[11px] font-bold text-emerald-200/75 mt-0.5">Boot {fmt(t.boot)} · Lap {lap} of {MAX_LAPS}</div>
                </div>
                <button onClick={() => setHowOpen(true)} className="w-10 h-10 rounded-xl grid place-items-center bg-white/10 border border-white/15" aria-label="How to play"><HelpCircle size={18} /></button>
            </header>

            <main className="relative flex-1 max-w-md w-full mx-auto min-h-[440px]">
                <div className="absolute left-[4%] right-[4%] top-[17%] bottom-[19%] rounded-[44%] p-[10px] bg-gradient-to-b from-[#a16207] via-[#78350f] to-[#451a03] shadow-[0_30px_60px_rgba(0,0,0,0.7),inset_0_2px_6px_rgba(255,255,255,0.25)]">
                    <div className="w-full h-full rounded-[44%] bg-[radial-gradient(ellipse_at_50%_40%,#15803d_0%,#166534_45%,#052e16_100%)] shadow-[inset_0_0_40px_rgba(0,0,0,0.6)] border border-amber-200/20 flex flex-col items-center justify-center gap-2">
                        <div ref={poolRef} className="flex items-center gap-2">
                            <ChipStack amount={st.pool || 10} size={20} />
                            <div className="text-left leading-none">
                                <div className="font-display font-black text-xl text-amber-200 tabular-nums">{fmt(st.pool)}</div>
                                <div className="text-[9px] font-black tracking-[0.22em] text-emerald-100/60 mt-0.5">POOL</div>
                            </div>
                        </div>
                        {st.pair && (
                            <div className="flex items-center gap-2">
                                <motion.div key={st.pair[0].id + st.turnsTaken} initial={{ y: -30, opacity: 0, rotate: -8 }} animate={{ y: 0, opacity: 1, rotate: -6 }} transition={{ type: 'spring', stiffness: 260, damping: 20 }}>
                                    <PlayingCard card={st.pair[0]} wr={-1} w={54} />
                                </motion.div>
                                <div className="w-[54px] h-[76px] grid place-items-center">
                                    <AnimatePresence mode="wait">
                                        {st.third ? (
                                            <motion.div key={st.third.id + st.turnsTaken} initial={{ rotateY: 90, scale: 1.15 }} animate={{ rotateY: 0, scale: 1 }} transition={{ delay: 0.35, duration: 0.35 }}
                                                className={`rounded-md ${st.outcome === 'between' ? 'shadow-[0_0_22px_rgba(74,222,128,0.95)]' : st.outcome === 'pass' ? '' : 'shadow-[0_0_22px_rgba(244,63,94,0.9)]'}`}>
                                                <PlayingCard card={st.third} wr={-1} w={54} />
                                            </motion.div>
                                        ) : (
                                            <motion.div key="back" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="opacity-90"><CardBack w={50} /></motion.div>
                                        )}
                                    </AnimatePresence>
                                </div>
                                <motion.div key={st.pair[1].id + st.turnsTaken} initial={{ y: -30, opacity: 0, rotate: 8 }} animate={{ y: 0, opacity: 1, rotate: 6 }} transition={{ type: 'spring', stiffness: 260, damping: 20, delay: 0.08 }}>
                                    <PlayingCard card={st.pair[1]} wr={-1} w={54} />
                                </motion.div>
                            </div>
                        )}
                        {st.pair && (
                            <div className="text-[10.5px] font-bold text-emerald-50/80 text-center px-6">
                                {st.phase === 'reveal'
                                    ? `${cur.name}: ${st.outcome === 'pass' ? 'passed' : st.outcome === 'between' ? 'between, wins!' : st.outcome === 'post' ? 'hit the post, pays double' : 'outside, loses'}`
                                    : `${st.turn === 0 ? 'Your' : `${cur.name}'s`} cards · ${needText(st.pair)}`}
                            </div>
                        )}
                    </div>
                </div>

                {st.players.map((p, i) => (
                    <Seat key={p.id} p={p} i={i} active={st.phase !== 'over' && st.turn === i}
                        winner={over && st.result.winners.includes(i)} bubble={st.phase === 'bet' && st.turn === i && thinking && i ? { key: 'think', text: 'thinking…', tone: 'bg-white text-slate-800' } : bubbleFor(lastByPlayer[i])}
                        seatRef={(el) => { seatRefs.current[i] = el; }} />
                ))}
            </main>

            <div className="relative z-20 max-w-md w-full mx-auto px-3 pt-1">
                {over ? (
                    <motion.div initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="rounded-3xl p-4 bg-black/60 border border-white/15 backdrop-blur">
                        <div className="text-center">
                            <div className={`font-display font-black text-2xl ${st.players[0].net > 0 ? 'text-amber-300' : 'text-slate-200'}`}>
                                {st.players[0].net > 0 ? `You won ${fmt(st.players[0].net)}!` : st.players[0].net === 0 ? 'You broke even' : `You lost ${fmt(-st.players[0].net)}`}
                            </div>
                            <div className="text-[12px] text-slate-300 mt-0.5">{st.result.reason === 'pool won' ? 'The pool is empty.' : `After ${MAX_LAPS} laps the pool was shared back.`}</div>
                            <div className="mt-2 flex justify-center gap-3 text-[11px] font-bold">
                                {st.players.map((p) => (
                                    <span key={p.id} className={p.net > 0 ? 'text-emerald-300' : p.net < 0 ? 'text-rose-300' : 'text-slate-300'}>{p.name} {p.net > 0 ? '+' : ''}{fmt(p.net)}</span>
                                ))}
                            </div>
                        </div>
                        <div className="mt-3 flex gap-2">
                            <button onClick={() => navigate('/')} className="w-[52px] min-h-[48px] rounded-2xl bg-white/10 border border-white/15 grid place-items-center" aria-label="Home"><HomeIcon size={18} /></button>
                            {refill ? (
                                <button onClick={() => { setChips(START); writeChips(START); playSound('coin'); setSt(null); }} className="flex-1 min-h-[48px] rounded-2xl font-black bg-amber-300 text-amber-950 flex items-center justify-center gap-1.5"><Gift size={17} /> Free 1,000 chips</button>
                            ) : (
                                <button onClick={() => deal(table, chips)} className="flex-1 min-h-[48px] rounded-2xl font-black bg-gradient-to-b from-emerald-300 to-emerald-500 text-emerald-950 flex items-center justify-center gap-1.5"><RotateCcw size={17} /> New round</button>
                            )}
                        </div>
                    </motion.div>
                ) : myTurn ? (
                    <div className="rounded-3xl p-3 bg-black/45 border border-white/10">
                        <div className="flex items-center justify-between text-[11px] font-bold text-slate-300 px-1">
                            <span>Your turn · {gap(st.pair)} {gap(st.pair) === 1 ? 'rank' : 'ranks'} between</span>
                            {o && <span className="text-emerald-300">Win chance {Math.round(o.between * 100)}%</span>}
                        </div>
                        {betOk ? (
                            <>
                                <div className="mt-2 flex items-center gap-2">
                                    <button onClick={() => setBet(clampBet(bet - t.boot))} className="w-11 h-11 rounded-xl bg-white/10 border border-white/15 grid place-items-center" aria-label="Less"><Minus size={18} /></button>
                                    <div className="flex-1 text-center">
                                        <div className="font-display font-black text-2xl text-amber-200 tabular-nums">{fmt(clampBet(bet))}</div>
                                        <input type="range" min={lo} max={hi} step={t.boot} value={clampBet(bet)} onChange={(e) => setBet(Number(e.target.value))} className="w-full accent-amber-300" aria-label="Bet" />
                                    </div>
                                    <button onClick={() => setBet(clampBet(bet + t.boot))} className="w-11 h-11 rounded-xl bg-white/10 border border-white/15 grid place-items-center" aria-label="More"><Plus size={18} /></button>
                                </div>
                                <div className="mt-1 flex gap-1.5 text-[11px] font-black">
                                    <button onClick={() => setBet(lo)} className="flex-1 py-1.5 rounded-lg bg-white/[0.07]">Min</button>
                                    <button onClick={() => setBet(clampBet(hi / 2))} className="flex-1 py-1.5 rounded-lg bg-white/[0.07]">Half</button>
                                    <button onClick={() => setBet(hi)} className="flex-1 py-1.5 rounded-lg bg-white/[0.07]">{hi >= st.pool ? 'Pool!' : 'Max'}</button>
                                </div>
                            </>
                        ) : (
                            <div className="mt-2 text-center text-[12px] text-slate-300">Not enough chips to bet this turn.</div>
                        )}
                        <div className="mt-2 flex gap-2">
                            <button onClick={() => myPlay(0)} className="flex-1 min-h-[50px] rounded-2xl font-black bg-slate-700/80 border border-white/10 active:scale-95 transition-transform">Pass</button>
                            <button onClick={() => myPlay(clampBet(bet))} disabled={!betOk} className="flex-[1.6] min-h-[50px] rounded-2xl font-black bg-gradient-to-b from-emerald-300 to-emerald-500 text-emerald-950 disabled:opacity-40 active:scale-95 transition-transform">Bet {fmt(clampBet(bet))}</button>
                        </div>
                    </div>
                ) : (
                    <div className="text-center text-[12px] text-slate-400 py-6">{st.phase === 'reveal' ? 'Turning the card…' : `${cur.name} is deciding…`}</div>
                )}
            </div>

            <HowTo open={howOpen} onClose={closeHow} />
        </div>
    );
}

function HowTo({ open, onClose }) {
    return (
        <AnimatePresence>
            {open && (
                <motion.div className="fixed inset-0 z-50 grid place-items-center bg-black/75 px-5" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
                    <motion.div initial={{ scale: 0.92, y: 10 }} animate={{ scale: 1, y: 0 }} onClick={(e) => e.stopPropagation()} className="w-full max-w-sm max-h-[86vh] overflow-y-auto no-scrollbar rounded-3xl p-5 bg-[#0b1f14] border border-white/15">
                        <div className="text-[11px] font-black tracking-[0.25em] text-emerald-300 text-center">HOW TO PLAY</div>
                        <h3 className="font-display font-extrabold text-2xl text-center mt-1">Moodu Mukkalu</h3>
                        <ul className="mt-3 space-y-2 text-[13px] text-slate-200 leading-relaxed">
                            <li><b>1.</b> Everyone puts the <b>boot</b> into the <b>pool</b>.</li>
                            <li><b>2.</b> On your turn you get <b>2 open cards</b>. A is 1, J 11, Q 12, K 13.</li>
                            <li><b>3.</b> <b>Bet</b> any amount up to the pool, or <b>Pass</b>.</li>
                            <li><b>4.</b> The third card is turned. <b>Between</b> your cards: you win your bet from the pool. <b>Outside</b>: your bet goes into the pool. <b>Same as one of your cards</b> (post): you pay <b>double</b>.</li>
                            <li><b>5.</b> Cards next to each other (like 7 and 8) can't have anything between, so you get a fresh pair.</li>
                            <li><b>6.</b> The round ends when someone empties the pool, or after {MAX_LAPS} laps (what's left is shared back).</li>
                        </ul>
                        <p className="mt-3 text-[11.5px] text-emerald-200/70">Tip: wide gaps like 2 and Q are worth a big bet. Free play chips only, no real money.</p>
                        <button onClick={onClose} className="btn-primary w-full mt-4" style={{ background: 'linear-gradient(135deg,#22c55e,#15803d)' }}>Let's play</button>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
}
