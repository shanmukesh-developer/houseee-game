import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppContext } from '../context/AppContext';
import { useNavigate } from 'react-router-dom';
import Ticket from '../components/Ticket';
import VoiceChat from '../components/VoiceChat';
import EmojiOverlay from '../components/EmojiOverlay';
import {
    ArrowLeft, Copy, Check, Share2, Crown, Coins, Play, Pause, RotateCcw, ChevronDown,
    Ticket as TicketIcon, Users, Trophy, MessageCircle, Send, Wand2, Gauge,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { playSound } from '../utils/audio';
import { reportGame } from '../utils/rewards';

import PortraitAvatar from '../components/Avatar';
// ── constants ───────────────────────────────────────────────────
const TICKET_PRICE = 2;
const MAX_TICKETS = 3;

// Prize share of everything collected (mirrors backend claimWin).
const CLAIMS = [
    { id: 'jaldi5', label: 'Early 5', pct: 0.10 },
    { id: 'fourCorners', label: '4 Corners', pct: 0.10 },
    { id: 'rowTop', label: 'Top Line', pct: 0.10 },
    { id: 'rowMid', label: 'Middle Line', pct: 0.10 },
    { id: 'rowBot', label: 'Bottom Line', pct: 0.10 },
    { id: 'fullHouse', label: 'Full House', pct: 0.50 },
];

const SPEEDS = [
    { ms: 6000, label: 'Slow' },
    { ms: 4000, label: 'Normal' },
    { ms: 2000, label: 'Turbo' },
];

const EMOJIS = ['🎉', '😂', '😮', '🔥', '👏', '😭'];

// Ball colour by decade, like a real Housie machine.
const BALL_COLORS = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#14b8a6', '#3b82f6', '#6366f1', '#a855f7', '#ec4899'];
const ballColor = (n) => BALL_COLORS[Math.min(8, Math.floor((n === 90 ? 89 : n) / 10))];

const PLAYER_COLORS = ['#f43f5e', '#3b82f6', '#22c55e', '#eab308', '#a855f7', '#ec4899', '#06b6d4', '#f97316', '#8b5cf6', '#14b8a6'];

const fmt = (n) => {
    const v = Number(n || 0);
    return Number.isInteger(v) ? v.toLocaleString('en-IN') : v.toLocaleString('en-IN', { maximumFractionDigits: 1 });
};

// ── claim checks on the player's own dabs (server re-validates) ──
const ticketNums = (t) => t.numbers.flat().filter(n => n !== 0);
const rowDone = (t, r, has) => {
    const row = t.numbers[r].filter(n => n !== 0);
    return row.length > 0 && row.every(has);
};
const cornersDone = (t, has) => {
    const top = t.numbers[0], bot = t.numbers[2];
    const corners = [top.find(n => n), [...top].reverse().find(n => n), bot.find(n => n), [...bot].reverse().find(n => n)];
    return corners.every(c => c && has(c));
};
const claimReady = (id, t, has) => {
    switch (id) {
        case 'jaldi5': return ticketNums(t).filter(has).length >= 5;
        case 'fourCorners': return cornersDone(t, has);
        case 'rowTop': return rowDone(t, 0, has);
        case 'rowMid': return rowDone(t, 1, has);
        case 'rowBot': return rowDone(t, 2, has);
        case 'fullHouse': return ticketNums(t).every(has);
        default: return false;
    }
};

// ── glossy lottery ball ─────────────────────────────────────────
function Ball({ n, size, dim = false }) {
    const col = ballColor(n);
    return (
        <div
            className="relative rounded-full grid place-items-center shrink-0"
            style={{
                width: size, height: size,
                background: `radial-gradient(circle at 32% 26%, #ffffff 0%, ${col} 30%, color-mix(in srgb, ${col} 55%, #000) 100%)`,
                boxShadow: `0 ${size * 0.08}px ${size * 0.16}px rgba(0,0,0,0.45), inset 0 -${size * 0.06}px ${size * 0.1}px rgba(0,0,0,0.3)`,
                opacity: dim ? 0.92 : 1,
            }}
        >
            <div
                className="rounded-full grid place-items-center bg-white"
                style={{ width: size * 0.62, height: size * 0.62, boxShadow: 'inset 0 -2px 4px rgba(0,0,0,0.18)' }}
            >
                <span className="font-display font-black tabular-nums leading-none" style={{ fontSize: size * 0.32, color: '#1f1630' }}>{n}</span>
            </div>
            <span className="absolute rounded-[50%] bg-white/55 pointer-events-none" style={{ left: size * 0.17, top: size * 0.1, width: size * 0.3, height: size * 0.14, transform: 'rotate(-28deg)' }} />
        </div>
    );
}

function Avatar({ p, color, size = 34 }) {
    if (/^a\d+$/.test(p?.avatar || '')) return <PortraitAvatar id={p.avatar} size={size} ring={color} />;
    const label = (p.avatar && !/^a\d+$/.test(p.avatar) && p.avatar.length <= 2) ? p.avatar : (p.name?.[0] || '?').toUpperCase();
    return (
        <span
            className="relative grid place-items-center rounded-full font-black text-white border-2 border-white/90 shrink-0"
            style={{ width: size, height: size, fontSize: size * 0.42, background: `radial-gradient(circle at 32% 28%, #ffffffaa 0%, ${color} 45%, color-mix(in srgb, ${color} 60%, #000) 100%)`, textShadow: '0 1px 2px rgba(0,0,0,0.5)' }}
        >{label}</span>
    );
}

export default function GameRoom() {
    const { user, gameState, socket, myTickets, roomCode, setRoomCode, setGameType } = useContext(AppContext);
    const navigate = useNavigate();

    const [messages, setMessages] = useState([]);
    const [chatInput, setChatInput] = useState('');
    const [chatOpen, setChatOpen] = useState(false);
    const [unread, setUnread] = useState(0);
    const [boardOpen, setBoardOpen] = useState(false);
    const [copied, setCopied] = useState(false);
    const [dabs, setDabs] = useState({}); // ticketId -> numbers dabbed
    const [autoMark, setAutoMark] = useState(() => { try { return localStorage.getItem('tambola_automark') === '1'; } catch { return false; } });
    const [claiming, setClaiming] = useState(null);
    const chatBoxRef = useRef(null);
    const chatOpenRef = useRef(chatOpen);
    useEffect(() => { chatOpenRef.current = chatOpen; }, [chatOpen]);

    const gs = gameState || {};
    const drawn = useMemo(() => gs.drawnNumbers || [], [gs.drawnNumbers]);
    const drawnSet = useMemo(() => new Set(drawn), [drawn]);
    const players = gs.players || [];
    const winners = gs.winners || {};
    const status = gs.status || 'waiting';
    const isHost = gs.hostId === user?.id;
    const tickets = useMemo(() => myTickets || [], [myTickets]);
    const finished = status === 'finished';
    const lobby = status === 'waiting' && drawn.length === 0;
    const running = status === 'active' && !gs.isPaused;
    const wallet = user?.walletBalance || 0;
    const pot = gs.totalCollected || 0;
    const current = drawn[0];
    const recent = drawn.slice(1, 6);

    const leaveRoom = () => { setRoomCode(null); setGameType(null); navigate('/'); };

    useEffect(() => { if (!user || !roomCode) navigate('/'); }, [user, roomCode, navigate]);
    // SV Pulse reward once the full house is claimed
    const fullHouseBy = winners.fullHouse?.userId;
    useEffect(() => {
        if (!fullHouseBy || !user) return;
        const mine = CLAIMS.filter(c => winners[c.id]?.userId === user.id).length;
        reportGame(fullHouseBy === user.id ? 'win' : 'lose', { bonus: mine * 15 });
    }, [fullHouseBy]); // eslint-disable-line react-hooks/exhaustive-deps

    // Chat
    useEffect(() => {
        if (!socket) return;
        const onMsg = (msg) => {
            setMessages(prev => [...prev.slice(-49), msg]);
            if (!chatOpenRef.current) setUnread(u => u + 1);
        };
        socket.on('chatMessage', onMsg);
        return () => socket.off('chatMessage', onMsg);
    }, [socket]);

    useEffect(() => {
        const box = chatBoxRef.current;
        if (box) box.scrollTop = box.scrollHeight;
    }, [messages, chatOpen]);

    // New number called → pop sound.
    const prevCount = useRef(drawn.length);
    useEffect(() => {
        if (drawn.length > prevCount.current) playSound('draw', { shakeScreen: false });
        prevCount.current = drawn.length;
    }, [drawn.length]);

    // Dabs are keyed by ticketId, so a fresh round (new ticket ids) starts clean.

    useEffect(() => { try { localStorage.setItem('tambola_automark', autoMark ? '1' : '0'); } catch { /* ignore */ } }, [autoMark]);

    // Effective marks per ticket (only called numbers ever count).
    const marksFor = (t, i) => {
        const id = t.ticketId || `t${i}`;
        if (autoMark) return ticketNums(t).filter(n => drawnSet.has(n));
        return (dabs[id] || []).filter(n => drawnSet.has(n));
    };
    const ticketMarks = tickets.map((t, i) => marksFor(t, i));

    const ready = {};
    CLAIMS.forEach(c => {
        ready[c.id] = tickets.some((t, i) => {
            const set = new Set(ticketMarks[i]);
            return claimReady(c.id, t, (n) => set.has(n));
        });
    });

    const dab = (t, i) => (n) => {
        const id = t.ticketId || `t${i}`;
        setDabs(prev => ({ ...prev, [id]: [...(prev[id] || []), n] }));
    };

    // ── actions (same events as before) ──
    const buyTicket = () => socket.emit('buyTicket', { userId: user.id, roomCode });
    const claim = (claimType) => {
        if (claiming) return;
        setClaiming(claimType);
        socket.emit('claimWin', { userId: user.id, roomCode, claimType });
        setTimeout(() => setClaiming(null), 1500);
    };
    const toggleDraw = () => {
        if (gs.isPaused) socket.emit('resumeDraw', { userId: user.id, roomCode });
        else socket.emit('pauseDraw', { userId: user.id, roomCode });
    };
    const setSpeed = (ms) => socket.emit('changeSpeed', { roomCode, userId: user.id, speed: ms });
    const restart = () => socket.emit('restartGame', { roomCode, userId: user.id });
    const sendChat = (e) => {
        e.preventDefault();
        if (!chatInput.trim()) return;
        socket.emit('sendChatMessage', { roomCode, userId: user.id, message: chatInput });
        setChatInput('');
    };
    const sendEmoji = (emoji) => socket.emit('sendEmoji', { roomCode, userId: user.id, emoji });

    const copyCode = async () => {
        try { await navigator.clipboard.writeText(roomCode); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* ignore */ }
    };
    const shareCode = async () => {
        const text = `Join my Tambola room on SV Game Zone! Room code: ${roomCode}`;
        if (navigator.share) {
            try { await navigator.share({ title: 'Tambola', text }); return; } catch { /* cancelled */ }
        }
        copyCode();
    };

    if (!user || !roomCode) return null;

    const colorOf = (id) => PLAYER_COLORS[Math.max(0, players.findIndex(p => p.id === id)) % PLAYER_COLORS.length];
    const winsOf = (id) => CLAIMS.filter(c => winners[c.id]?.userId === id).length;
    const canBuy = tickets.length < MAX_TICKETS && !finished && wallet >= TICKET_PRICE;
    const fullHouse = winners.fullHouse;

    const statusText = finished
        ? (fullHouse ? (fullHouse.userId === user.id ? 'Full House! You won the round 🎉' : `Full House by ${fullHouse.name}`) : 'All 90 numbers called')
        : lobby
            ? (isHost ? (players.length < 2 ? `Share code ${roomCode} so friends can join` : 'Everyone ready? Tap Start calling') : 'Waiting for the host to start calling…')
            : gs.isPaused
                ? 'Calling paused by the host'
                : tickets.length ? 'Tap called numbers on your tickets to dab them' : 'Buy a ticket to join this round';

    return (
        <div className="min-h-screen w-full overflow-x-hidden text-white bg-[radial-gradient(ellipse_at_top,#7a1d4f_0%,#3a0f36_45%,#14061b_100%)] pb-[max(env(safe-area-inset-bottom),14px)]">
            <style>{`
                @keyframes tambolaHalo { 0% { transform: scale(0.8); opacity: 0.7; } 100% { transform: scale(1.7); opacity: 0; } }
                @keyframes tambolaBreathe { 0%,100% { box-shadow: 0 0 0 0 rgba(251,191,36,0.55); } 50% { box-shadow: 0 0 0 6px rgba(251,191,36,0); } }
                @keyframes tambolaFloat { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-4px); } }
                .tambola-halo { animation: tambolaHalo 0.9s ease-out both; }
                .tambola-ready { animation: tambolaBreathe 1.6s ease-in-out infinite; }
                .tambola-float { animation: tambolaFloat 3s ease-in-out infinite; }
            `}</style>
            <EmojiOverlay />

            <div className="w-full max-w-xl mx-auto px-3 flex flex-col gap-3">
                {/* ── Header ── */}
                <header className="flex items-center gap-2 pt-[max(env(safe-area-inset-top),10px)]">
                    <button onClick={leaveRoom} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Leave room"><ArrowLeft size={20} /></button>
                    <div className="flex-1 min-w-0">
                        <div className="font-display font-extrabold text-lg leading-none">Tambola <span className="text-pink-200/70 font-bold text-sm">Housie</span></div>
                        <button onClick={copyCode} className="mt-1 inline-flex items-center gap-1.5 text-xs text-pink-200/90 font-mono tracking-[0.25em]">
                            {roomCode} {copied ? <Check size={12} /> : <Copy size={12} />}
                        </button>
                    </div>
                    <div className="flex items-center gap-1.5 pl-1.5 pr-3 py-1 rounded-full bg-gradient-to-b from-amber-300/20 to-amber-500/10 border border-amber-300/40" title="Your coins">
                        <span className="w-6 h-6 rounded-full grid place-items-center bg-gradient-to-br from-yellow-200 to-amber-500 shadow-inner"><Coins size={13} className="text-amber-900" /></span>
                        <span className="font-black text-amber-200 tabular-nums">{fmt(wallet)}</span>
                    </div>
                </header>

                {/* ── Lobby: room code ── */}
                {lobby && (
                    <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
                        className="relative rounded-3xl p-4 text-center bg-gradient-to-b from-white/12 to-white/[0.04] border border-white/15 shadow-[0_18px_40px_-14px_rgba(0,0,0,0.8)] overflow-hidden">
                        <div className="absolute -top-16 left-1/2 -translate-x-1/2 w-64 h-40 rounded-full bg-pink-500/25 blur-3xl pointer-events-none" />
                        <div className="relative text-[11px] font-bold uppercase tracking-[0.25em] text-pink-200/80">Room code</div>
                        <div className="relative mt-2 flex justify-center gap-1.5">
                            {roomCode.split('').map((ch, i) => (
                                <span key={i} className="w-11 h-12 rounded-xl grid place-items-center font-mono font-black text-2xl bg-gradient-to-b from-white to-pink-100 text-[#3a0f36] shadow-[0_4px_0_#be185d,0_8px_14px_rgba(0,0,0,0.35)]">{ch}</span>
                            ))}
                        </div>
                        <div className="relative mt-4 grid grid-cols-2 gap-2">
                            <button onClick={copyCode} className="flex items-center justify-center gap-2 rounded-2xl py-3 font-bold bg-white/10 border border-white/20 active:scale-[0.98] transition-transform">
                                {copied ? <><Check size={17} /> Copied</> : <><Copy size={17} /> Copy</>}
                            </button>
                            <button onClick={shareCode} className="btn-primary !py-3" style={{ background: 'linear-gradient(135deg,#f472b6,#db2777)' }}>
                                <Share2 size={17} /> Share
                            </button>
                        </div>
                        <div className="relative mt-3 text-xs text-pink-100/70 flex items-center justify-center gap-1.5">
                            <Users size={13} /> {players.length} {players.length === 1 ? 'player' : 'players'} in the room
                        </div>
                    </motion.section>
                )}

                {/* ── Caller stage ── */}
                {!lobby && (
                    <section className="relative rounded-3xl p-3 bg-gradient-to-b from-[#2a0b2f] to-[#1a0820] border border-pink-300/20 shadow-[0_18px_40px_-14px_rgba(0,0,0,0.85)] overflow-hidden">
                        <div className="absolute -top-20 -left-10 w-56 h-56 rounded-full bg-fuchsia-500/20 blur-3xl pointer-events-none" />
                        <div className="relative flex items-center gap-3">
                            <div className="relative grid place-items-center shrink-0" style={{ width: 112, height: 112 }}>
                                <div className="absolute inset-0 rounded-full bg-black/30 border border-white/10" />
                                <AnimatePresence mode="popLayout">
                                    {current ? (
                                        <motion.div key={current} className="relative"
                                            initial={{ scale: 0.2, rotate: -140, y: -30, opacity: 0 }}
                                            animate={{ scale: 1, rotate: 0, y: 0, opacity: 1 }}
                                            exit={{ scale: 0.4, opacity: 0, x: 40 }}
                                            transition={{ type: 'spring', stiffness: 380, damping: 18 }}>
                                            <span className="tambola-halo absolute inset-0 rounded-full border-4 pointer-events-none" style={{ borderColor: ballColor(current) }} />
                                            <Ball n={current} size={104} />
                                        </motion.div>
                                    ) : (
                                        <motion.span key="none" className="text-4xl" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>🎱</motion.span>
                                    )}
                                </AnimatePresence>
                            </div>
                            <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2">
                                    <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-black uppercase tracking-widest ${finished ? 'bg-slate-500/30 text-slate-200' : running ? 'bg-emerald-400/20 text-emerald-300' : 'bg-amber-400/20 text-amber-200'}`}>
                                        <span className={`w-1.5 h-1.5 rounded-full ${finished ? 'bg-slate-300' : running ? 'bg-emerald-400 animate-pulse' : 'bg-amber-300'}`} />
                                        {finished ? 'Finished' : running ? 'Live' : 'Paused'}
                                    </span>
                                    <span className="text-[11px] text-pink-100/70 font-semibold tabular-nums">{drawn.length}/90</span>
                                </div>
                                <div className="mt-1 text-[11px] font-bold uppercase tracking-[0.18em] text-pink-200/60">Last called</div>
                                <div className="mt-1.5 flex gap-1.5 h-8">
                                    <AnimatePresence initial={false}>
                                        {recent.map(n => (
                                            <motion.div key={n} layout initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0, opacity: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 24 }}>
                                                <Ball n={n} size={32} dim />
                                            </motion.div>
                                        ))}
                                    </AnimatePresence>
                                    {recent.length === 0 && <span className="text-xs text-pink-100/50 self-center">—</span>}
                                </div>
                            </div>
                        </div>
                    </section>
                )}

                {/* Status line */}
                <AnimatePresence mode="wait">
                    <motion.div key={statusText} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                        className={`text-center text-sm font-bold -mt-1 ${finished ? 'text-amber-200' : running ? 'text-emerald-300' : 'text-pink-100/85'}`}>
                        {statusText}
                    </motion.div>
                </AnimatePresence>

                {/* ── Host controls ── */}
                {isHost && (
                    <section className="rounded-2xl p-3 bg-gradient-to-b from-amber-300/[0.12] to-amber-500/[0.04] border border-amber-300/35">
                        <div className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-[0.2em] text-amber-200">
                            <Crown size={13} /> Host controls
                        </div>
                        {finished ? (
                            <button onClick={restart} className="btn-primary w-full mt-2.5" style={{ background: 'linear-gradient(135deg,#fbbf24,#d97706)', color: '#3a1d00' }}>
                                <RotateCcw size={18} /> Play next game
                            </button>
                        ) : (
                            <div className="mt-2.5 flex items-stretch gap-2">
                                <button onClick={toggleDraw}
                                    className="btn-primary !px-4 shrink-0"
                                    style={{ background: gs.isPaused ? 'linear-gradient(135deg,#34d399,#059669)' : 'linear-gradient(135deg,#fb7185,#e11d48)' }}>
                                    {gs.isPaused ? <><Play size={18} fill="currentColor" /> {drawn.length ? 'Resume' : 'Start calling'}</> : <><Pause size={18} fill="currentColor" /> Pause</>}
                                </button>
                                <div className="flex-1 min-w-0 rounded-2xl bg-black/25 border border-white/10 p-1 grid grid-cols-3 gap-1" role="radiogroup" aria-label="Calling speed">
                                    {SPEEDS.map(s => {
                                        const on = (gs.drawSpeed || 4000) === s.ms;
                                        return (
                                            <button key={s.ms} onClick={() => setSpeed(s.ms)} role="radio" aria-checked={on}
                                                className={`rounded-xl text-[11px] font-bold leading-tight flex flex-col items-center justify-center transition-colors ${on ? 'bg-amber-300 text-amber-950 shadow' : 'text-amber-100/70'}`}>
                                                {s.label}<span className="text-[9px] opacity-70 font-semibold">{s.ms / 1000}s</span>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        )}
                        {!finished && <div className="mt-2 flex items-center gap-1 text-[10px] text-amber-100/60"><Gauge size={11} /> A new number is called every {(gs.drawSpeed || 4000) / 1000}s while live.</div>}
                    </section>
                )}

                {/* ── Prize claims ── */}
                <section className="rounded-2xl p-3 bg-white/[0.06] border border-white/10">
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-[0.2em] text-pink-100/80"><Trophy size={13} className="text-amber-300" /> Prizes</div>
                        <div className="flex items-center gap-1 text-xs font-bold text-amber-200">
                            Pool <Coins size={12} /> <span className="tabular-nums">{fmt(gs.prizePool)}</span>
                        </div>
                    </div>
                    <div className="mt-2.5 grid grid-cols-3 gap-2">
                        {CLAIMS.map(c => {
                            const w = winners[c.id];
                            const isReady = !w && ready[c.id] && !finished;
                            const mine = w?.userId === user.id;
                            return (
                                <button key={c.id} onClick={() => claim(c.id)} disabled={!isReady || claiming === c.id}
                                    className={`relative rounded-2xl px-1.5 py-2 text-center transition-all overflow-hidden ${w
                                        ? mine ? 'bg-gradient-to-b from-amber-300/30 to-amber-500/15 border border-amber-300/60' : 'bg-white/[0.04] border border-white/10'
                                        : isReady ? 'tambola-ready bg-gradient-to-b from-amber-300 to-amber-500 text-amber-950 border border-amber-200 shadow-[0_6px_16px_-6px_rgba(251,191,36,0.9)]'
                                            : 'bg-white/[0.07] border border-white/10'}`}>
                                    {isReady && <span className="absolute inset-x-2 top-0.5 h-1/2 rounded-xl bg-white/30 pointer-events-none" />}
                                    <div className={`relative text-[12px] font-extrabold leading-tight ${w && !mine ? 'text-white/45' : ''}`}>{c.label}</div>
                                    {w ? (
                                        <div className={`relative mt-0.5 text-[10px] font-bold truncate ${mine ? 'text-amber-200' : 'text-pink-100/60'}`}>
                                            <Check size={10} className="inline -mt-0.5" /> {mine ? 'You' : w.name}
                                        </div>
                                    ) : (
                                        <div className={`relative mt-0.5 text-[10px] font-bold flex items-center justify-center gap-0.5 ${isReady ? 'text-amber-950' : 'text-amber-200/80'}`}>
                                            {isReady ? 'CLAIM!' : <><Coins size={10} /> {fmt(pot * c.pct)}</>}
                                        </div>
                                    )}
                                </button>
                            );
                        })}
                    </div>
                </section>

                {/* Finished banner */}
                {finished && (
                    <motion.section initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
                        className="rounded-2xl p-4 text-center bg-gradient-to-b from-amber-300/25 to-pink-500/10 border border-amber-300/40">
                        <div className="text-3xl tambola-float">🏆</div>
                        <div className="mt-1 font-display font-extrabold text-xl text-amber-100">
                            {fullHouse?.userId === user.id ? 'You won! 🎉' : 'Game over'}
                        </div>
                        <div className="text-xs text-pink-100/75 mt-0.5">
                            {isHost ? 'Start the next round from Host controls.' : 'Waiting for the host to start the next game…'}
                        </div>
                    </motion.section>
                )}

                {/* ── My tickets ── */}
                <section className="flex flex-col gap-3">
                    <div className="flex items-center gap-2">
                        <div className="text-[11px] font-black uppercase tracking-[0.2em] text-pink-100/80 flex items-center gap-1.5">
                            <TicketIcon size={13} /> My tickets <span className="text-pink-100/50">{tickets.length}/{MAX_TICKETS}</span>
                        </div>
                        {tickets.length > 0 && (
                            <button onClick={() => setAutoMark(a => !a)} role="switch" aria-checked={autoMark}
                                className="ml-auto flex items-center gap-1.5 text-[11px] font-bold">
                                <Wand2 size={13} className={autoMark ? 'text-emerald-300' : 'text-white/40'} />
                                <span className={autoMark ? 'text-emerald-300' : 'text-white/50'}>Auto-dab</span>
                                <span className={`relative w-9 h-5 rounded-full transition-colors ${autoMark ? 'bg-emerald-500' : 'bg-white/15'}`}>
                                    <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${autoMark ? 'translate-x-[18px]' : 'translate-x-0.5'}`} />
                                </span>
                            </button>
                        )}
                    </div>

                    {tickets.length === 0 ? (
                        <div className="relative rounded-3xl p-5 text-center border-2 border-dashed border-pink-200/25 bg-white/[0.04]">
                            <div className="mx-auto w-40 rotate-[-4deg] tambola-float">
                                <div className="rounded-t-xl overflow-hidden shadow-xl">
                                    <div className="h-5 bg-gradient-to-r from-rose-500 to-rose-700" />
                                    <div className="bg-[#fbf3de] p-1.5 grid grid-cols-9 gap-[2px]">
                                        {Array.from({ length: 27 }, (_, i) => (
                                            <span key={i} className={`aspect-square rounded-[2px] ${[0, 3, 5, 7, 8, 10, 11, 13, 16, 17, 19, 21, 22, 24, 26].includes(i) ? 'bg-[#e7d9b4]' : 'bg-transparent'}`} />
                                        ))}
                                    </div>
                                </div>
                            </div>
                            <h3 className="mt-4 font-display font-extrabold text-xl">Ready to play?</h3>
                            <p className="text-sm text-pink-100/70 mt-1">Grab up to {MAX_TICKETS} tickets for this round.</p>
                            <button onClick={buyTicket} disabled={!canBuy} className="btn-primary w-full mt-4" style={{ background: 'linear-gradient(135deg,#f472b6,#be185d)' }}>
                                <TicketIcon size={18} /> {finished ? 'Round finished' : wallet < TICKET_PRICE ? 'Not enough coins' : <>Buy ticket · <Coins size={15} /> {TICKET_PRICE}</>}
                            </button>
                        </div>
                    ) : (
                        <>
                            {tickets.map((t, i) => (
                                <motion.div key={t.ticketId || i} initial={{ opacity: 0, y: 14, rotate: -1.5 }} animate={{ opacity: 1, y: 0, rotate: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 22 }}>
                                    <Ticket ticketData={t} index={i} drawnNumbers={drawn} marks={ticketMarks[i]} onDab={dab(t, i)} autoMark={autoMark} />
                                </motion.div>
                            ))}
                            {tickets.length < MAX_TICKETS && !finished && (
                                <button onClick={buyTicket} disabled={!canBuy}
                                    className="flex items-center justify-center gap-2 rounded-2xl py-3 font-bold border-2 border-dashed border-pink-200/30 text-pink-100 bg-white/[0.04] active:scale-[0.98] transition-transform disabled:opacity-40">
                                    <TicketIcon size={17} /> {wallet < TICKET_PRICE ? 'Not enough coins for another ticket' : <>Add another ticket · <Coins size={14} /> {TICKET_PRICE}</>}
                                </button>
                            )}
                        </>
                    )}
                </section>

                {/* ── 1–90 board ── */}
                <section className="rounded-2xl bg-white/[0.06] border border-white/10 overflow-hidden">
                    <button onClick={() => setBoardOpen(o => !o)} className="w-full flex items-center gap-2 px-3 py-2.5" aria-expanded={boardOpen}>
                        <span className="text-[11px] font-black uppercase tracking-[0.2em] text-pink-100/80">Number board</span>
                        <span className="text-[11px] font-bold text-pink-100/50 tabular-nums">{drawn.length} called · {90 - drawn.length} left</span>
                        <ChevronDown size={16} className={`ml-auto transition-transform ${boardOpen ? 'rotate-180' : ''}`} />
                    </button>
                    <AnimatePresence initial={false}>
                        {boardOpen && (
                            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.22 }}>
                                <div className="px-2.5 pb-3 grid grid-cols-10 gap-1">
                                    {Array.from({ length: 90 }, (_, i) => i + 1).map(n => {
                                        const on = drawnSet.has(n);
                                        const last = n === current;
                                        return (
                                            <div key={n}
                                                className={`h-7 rounded-md grid place-items-center text-[11px] font-black tabular-nums transition-colors ${on ? 'text-[#3a1500]' : 'text-white/35 bg-white/[0.05]'} ${last ? 'ring-2 ring-white ring-offset-1 ring-offset-[#2a0b2f]' : ''}`}
                                                style={on ? { background: 'linear-gradient(180deg,#fde68a 0%,#f59e0b 100%)', boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.6), 0 1px 2px rgba(0,0,0,0.4)' } : undefined}>
                                                {n}
                                            </div>
                                        );
                                    })}
                                </div>
                            </motion.div>
                        )}
                    </AnimatePresence>
                </section>

                {/* ── Players ── */}
                <section className="rounded-2xl p-3 bg-white/[0.06] border border-white/10">
                    <div className="flex items-center justify-between">
                        <div className="text-[11px] font-black uppercase tracking-[0.2em] text-pink-100/80 flex items-center gap-1.5"><Users size={13} /> Players <span className="text-pink-100/50">{players.length}</span></div>
                        <div className="flex items-center gap-1 rounded-full bg-amber-300/15 border border-amber-300/35 px-2.5 py-1 text-xs font-black text-amber-200">
                            <Trophy size={12} /> Pool <Coins size={12} /> <span className="tabular-nums">{fmt(gs.prizePool)}</span>
                        </div>
                    </div>
                    <div className="mt-2.5 flex flex-col gap-1.5 max-h-56 overflow-y-auto no-scrollbar">
                        {players.map(p => {
                            const wins = winsOf(p.id);
                            const me = p.id === user.id;
                            return (
                                <div key={p.id} className={`flex items-center gap-2.5 rounded-xl px-2 py-1.5 ${me ? 'bg-pink-400/15 border border-pink-300/30' : 'bg-black/15 border border-transparent'}`}>
                                    <Avatar p={p} color={colorOf(p.id)} />
                                    <div className="flex-1 min-w-0 leading-tight">
                                        <div className="text-sm font-bold truncate flex items-center gap-1">
                                            {p.id === gs.hostId && <Crown size={12} className="text-amber-300 shrink-0" />}
                                            <span className="truncate">{me ? `${p.name} (You)` : p.name}</span>
                                        </div>
                                        {wins > 0 && <div className="text-[10px] font-bold text-amber-300">🏆 {wins} {wins === 1 ? 'prize' : 'prizes'}</div>}
                                    </div>
                                    <div className="flex items-center gap-1 text-xs font-bold text-amber-200/90 tabular-nums"><Coins size={12} /> {fmt(me ? wallet : p.walletBalance)}</div>
                                </div>
                            );
                        })}
                    </div>
                    {players.length > 1 && <div className="mt-3 flex justify-center"><VoiceChat /></div>}
                </section>

                {/* ── Chat + emojis ── */}
                <section className="rounded-2xl bg-white/[0.06] border border-white/10 overflow-hidden">
                    <div className="flex items-center gap-1 px-2 pt-2">
                        {EMOJIS.map(e => (
                            <button key={e} onClick={() => sendEmoji(e)} className="flex-1 h-10 rounded-xl text-xl grid place-items-center bg-white/[0.06] active:scale-90 transition-transform" aria-label={`Send ${e}`}>{e}</button>
                        ))}
                    </div>
                    <button onClick={() => { setChatOpen(o => !o); setUnread(0); }} className="w-full flex items-center gap-2 px-3 py-2.5" aria-expanded={chatOpen}>
                        <MessageCircle size={15} className="text-pink-200" />
                        <span className="text-[11px] font-black uppercase tracking-[0.2em] text-pink-100/80">Room chat</span>
                        {!chatOpen && unread > 0 && <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-rose-500 text-[11px] font-black grid place-items-center">{unread}</span>}
                        {!chatOpen && messages.length > 0 && (
                            <span className="flex-1 min-w-0 truncate text-left text-xs text-white/50">{messages[messages.length - 1].senderName}: {messages[messages.length - 1].message}</span>
                        )}
                        <ChevronDown size={16} className={`ml-auto shrink-0 transition-transform ${chatOpen ? 'rotate-180' : ''}`} />
                    </button>
                    {chatOpen && (
                        <div className="px-3 pb-3">
                            <div ref={chatBoxRef} className="h-44 overflow-y-auto no-scrollbar flex flex-col gap-1.5 rounded-xl bg-black/20 p-2">
                                {messages.length === 0 && <div className="m-auto text-xs text-white/40">Say hi to the room 👋</div>}
                                {messages.map(m => {
                                    const mine = m.senderId === user.id;
                                    return (
                                        <div key={m.id} className={`max-w-[85%] rounded-2xl px-3 py-1.5 text-sm break-words ${mine ? 'self-end bg-pink-500/35 rounded-br-md' : 'self-start bg-white/10 rounded-bl-md'}`}>
                                            {!mine && <div className="text-[10px] font-bold text-pink-200/80">{m.senderName}</div>}
                                            <div className="text-white/95">{m.message}</div>
                                        </div>
                                    );
                                })}
                            </div>
                            <form onSubmit={sendChat} className="mt-2 flex gap-2">
                                <input type="text" value={chatInput} onChange={e => setChatInput(e.target.value)} placeholder="Type a message…" maxLength={100}
                                    className="flex-1 min-w-0 rounded-xl bg-black/30 border border-white/15 px-3 py-2.5 text-sm outline-none focus:border-pink-300/60" />
                                <button type="submit" disabled={!chatInput.trim()} className="px-3.5 rounded-xl bg-gradient-to-br from-pink-400 to-rose-600 font-bold disabled:opacity-40" aria-label="Send message"><Send size={17} /></button>
                            </form>
                        </div>
                    )}
                </section>
            </div>
        </div>
    );
}
