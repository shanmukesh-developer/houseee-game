import React, { memo, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppContext } from '../context/AppContext';
import { useLocation, useNavigate } from 'react-router-dom';
import Ticket from '../components/Ticket';
import TambolaDrum from '../components/TambolaDrum';
import VoiceChat from '../components/VoiceChat';
import EmojiOverlay from '../components/EmojiOverlay';
import {
    ArrowLeft, Copy, Check, Share2, Crown, Coins, Play, Pause, RotateCcw, ChevronDown, Home as HomeIcon,
    Ticket as TicketIcon, Users, Trophy, MessageCircle, Send, Wand2, HelpCircle, Volume2, VolumeX, Flame, ArrowUp, ArrowDown,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { playSound } from '../utils/audio';
import { comboSound, popText, nearMiss, burst } from '../utils/rush';
import { reportGame } from '../utils/rewards';
import PortraitAvatar from '../components/Avatar';

// ── constants ───────────────────────────────────────────────────
const TICKET_PRICE = 2;
const MAX_TICKETS = 3;
const HOWTO_KEY = 'sv_seen_tambola';
const HUNCH_BEST_KEY = 'tambola_hunch_best';
const NO_NUMBERS = [];
let mountedRooms = 0; // GameRoom instances on screen
const NO_WINNERS = {};
const HUNCH_ZERO = { streak: 0, right: 0, total: 0, last: null };

const SOLO_BOTS = [
    { id: 'bot-meera', name: 'Meera', avatar: 'a9', walletBalance: 120 },
    { id: 'bot-kabir', name: 'Kabir', avatar: 'a6', walletBalance: 140 },
    { id: 'bot-zoya', name: 'Zoya', avatar: 'a14', walletBalance: 95 },
];

function generateLocalTicket(seq = 1) {
    const ticket = [
        [0, 0, 0, 0, 0, 0, 0, 0, 0],
        [0, 0, 0, 0, 0, 0, 0, 0, 0],
        [0, 0, 0, 0, 0, 0, 0, 0, 0],
    ];
    const colRanges = [[1, 9], [10, 19], [20, 29], [30, 39], [40, 49], [50, 59], [60, 69], [70, 79], [80, 90]];
    for (let r = 0; r < 3; r++) {
        const cols = Array.from({ length: 9 }, (_, i) => i).sort(() => Math.random() - 0.5).slice(0, 5).sort((a, b) => a - b);
        for (const c of cols) {
            let num;
            do {
                num = Math.floor(Math.random() * (colRanges[c][1] - colRanges[c][0] + 1)) + colRanges[c][0];
            } while (ticket[0][c] === num || ticket[1][c] === num || ticket[2][c] === num);
            ticket[r][c] = num;
        }
    }
    for (let c = 0; c < 9; c++) {
        const colNums = [ticket[0][c], ticket[1][c], ticket[2][c]].filter(n => n !== 0).sort((a, b) => a - b);
        let idx = 0;
        for (let r = 0; r < 3; r++) if (ticket[r][c] !== 0) ticket[r][c] = colNums[idx++];
    }
    return { ticketId: `TKT-SOLO-${seq}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`, numbers: ticket };
}

function makeSoloRound(me) {
    const botTickets = {};
    SOLO_BOTS.forEach((b, i) => { botTickets[b.id] = [generateLocalTicket(i * 2 + 1), generateLocalTicket(i * 2 + 2)]; });
    const myInit = [generateLocalTicket(10)];
    const totalCollected = (SOLO_BOTS.length * 2 + 1) * TICKET_PRICE;
    return {
        state: {
            code: 'SOLO',
            hostId: me.id,
            players: [me, ...SOLO_BOTS],
            drawnNumbers: [],
            prizePool: totalCollected,
            totalCollected,
            status: 'waiting',
            isPaused: true,
            drawSpeed: 3500,
            winners: {},
        },
        myTickets: myInit,
        botTickets,
    };
}

// Prize share of everything collected (mirrors backend claimWin).
const CLAIMS = [
    { id: 'jaldi5', label: 'Early 5', short: 'Early 5', pct: 0.10, icon: '⚡' },
    { id: 'fourCorners', label: '4 Corners', short: 'Corners', pct: 0.10, icon: '◰' },
    { id: 'rowTop', label: 'Top Line', short: 'Top', pct: 0.10, icon: '▔' },
    { id: 'rowMid', label: 'Middle Line', short: 'Middle', pct: 0.10, icon: '═' },
    { id: 'rowBot', label: 'Bottom Line', short: 'Bottom', pct: 0.10, icon: '▁' },
    { id: 'fullHouse', label: 'Full House', short: 'Full House', pct: 0.50, icon: '🏠' },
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

// ── the caller's line for each number (classic housie calls + spoken digits) ──
const NICK = {
    1: 'Kelly’s eye', 2: 'Me and you', 3: 'Cup of tea', 4: 'Knock at the door', 5: 'Man alive', 7: 'Lucky seven',
    8: 'Garden gate', 9: 'Doctor’s orders', 11: 'Legs eleven', 12: 'One dozen', 13: 'Unlucky for some', 16: 'Sweet sixteen',
    21: 'Key of the door', 22: 'Two little ducks', 45: 'Halfway there', 50: 'Half a century', 55: 'Snakes alive',
    66: 'Clickety click', 88: 'Two fat ladies', 90: 'Top of the shop',
};
const DIG = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const TEENS = ['ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const words = (n) => (n < 10 ? DIG[n] : n < 20 ? TEENS[n - 10] : TENS[Math.floor(n / 10)] + (n % 10 ? `-${DIG[n % 10]}` : ''));
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const callLine = (n) => {
    if (NICK[n]) return NICK[n];
    if (n < 10) return `Only number ${DIG[n]}`;
    return `${cap(DIG[Math.floor(n / 10)])} and ${DIG[n % 10]}, ${words(n)}`;
};

// ── claim maths on a ticket ──────────────────────────────────────
const ticketNums = (t) => t.numbers.flat().filter(n => n !== 0);
const cornersOf = (t) => {
    const top = t.numbers[0], bot = t.numbers[2];
    return [top.find(n => n), [...top].reverse().find(n => n), bot.find(n => n), [...bot].reverse().find(n => n)].filter(Boolean);
};
const cellsFor = (id, t) => {
    switch (id) {
        case 'fourCorners': return cornersOf(t);
        case 'rowTop': return t.numbers[0].filter(n => n);
        case 'rowMid': return t.numbers[1].filter(n => n);
        case 'rowBot': return t.numbers[2].filter(n => n);
        default: return ticketNums(t);
    }
};
// how many of `has` are still missing for this claim (0 = complete)
const missingFor = (id, t, has) => {
    const cells = cellsFor(id, t);
    const got = cells.filter(has).length;
    if (id === 'jaldi5') return Math.max(0, 5 - got);
    return cells.length - got;
};

// ── glossy lottery ball ─────────────────────────────────────────
const Ball = memo(function Ball({ n, size }) {
    const col = ballColor(n);
    return (
        <div
            className="relative rounded-full grid place-items-center shrink-0"
            style={{
                width: size, height: size,
                background: `radial-gradient(circle at 32% 26%, #ffffff 0%, ${col} 32%, color-mix(in srgb, ${col} 55%, #000) 100%)`,
                boxShadow: `0 ${size * 0.08}px ${size * 0.16}px rgba(0,0,0,0.45), inset 0 -${size * 0.06}px ${size * 0.1}px rgba(0,0,0,0.3)`,
            }}
        >
            <div className="rounded-full grid place-items-center bg-white" style={{ width: size * 0.6, height: size * 0.6, boxShadow: 'inset 0 -2px 4px rgba(0,0,0,0.18)' }}>
                <span className="font-display font-black tabular-nums leading-none" style={{ fontSize: size * 0.31, color: '#1f1630' }}>{n}</span>
            </div>
            <span className="absolute rounded-[50%] bg-white/55 pointer-events-none" style={{ left: size * 0.17, top: size * 0.1, width: size * 0.3, height: size * 0.14, transform: 'rotate(-28deg)' }} />
        </div>
    );
});

function Avatar({ p, color, size = 34 }) {
    if (/^a\d+$/.test(p?.avatar || '')) return <PortraitAvatar id={p.avatar} size={size} ring={color} />;
    const label = (p?.avatar && p.avatar.length <= 2) ? p.avatar : (p?.name?.[0] || '?').toUpperCase();
    return (
        <span
            className="relative grid place-items-center rounded-full font-black text-white border-2 border-white/90 shrink-0"
            style={{ width: size, height: size, fontSize: size * 0.42, background: `radial-gradient(circle at 32% 28%, #ffffffaa 0%, ${color} 45%, color-mix(in srgb, ${color} 60%, #000) 100%)`, textShadow: '0 1px 2px rgba(0,0,0,0.5)' }}
        >{label}</span>
    );
}

// ── background (static gradients + two slow drifting glows, transform only) ──
const Backdrop = memo(function Backdrop() {
    return (
        <div className="fixed inset-0 -z-10 overflow-hidden pointer-events-none" aria-hidden style={{ transform: 'translateZ(0)', contain: 'strict' }}>
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,#8a1f5a_0%,#3f0f3b_45%,#14061b_100%)]" />
            <div className="tmb-drift absolute -top-24 -left-24 w-[420px] h-[420px] rounded-full" style={{ background: 'radial-gradient(circle, rgba(244,114,182,0.22), transparent 65%)' }} />
            <div className="tmb-drift absolute top-[45%] -right-40 w-[480px] h-[480px] rounded-full" style={{ background: 'radial-gradient(circle, rgba(251,191,36,0.12), transparent 65%)', animationDelay: '-9s', animationDuration: '26s' }} />
            <div className="absolute inset-0 opacity-[0.06]" style={{ backgroundImage: 'radial-gradient(circle at 1px 1px, #fff 1px, transparent 0)', backgroundSize: '22px 22px' }} />
        </div>
    );
});

// ── first-time how-to ───────────────────────────────────────────
function HowToCard({ open, onClose }) {
    const rows = [
        ['🎟️', `Buy up to ${MAX_TICKETS} tickets (${TICKET_PRICE} coins each). Every coin goes into the prize pool.`],
        ['🔔', 'Numbers are called live. Tap them on your ticket, or switch on Auto-dab.'],
        ['🏆', 'Claim Early 5, 4 Corners, a line or Full House before anyone else. Claim buttons light up when you’re ready.'],
        ['🔮', 'Twist — Hunch: guess if the next ball is higher or lower. Build a streak while you wait!'],
    ];
    return (
        <AnimatePresence>
            {open && (
                <motion.div className="fixed inset-0 z-[90] grid place-items-center bg-[#12041a]/80 px-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
                    <motion.div initial={{ scale: 0.85, y: 24 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9, opacity: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 20 }}
                        onClick={e => e.stopPropagation()}
                        className="w-full max-w-xs rounded-[26px] p-[2px] bg-gradient-to-b from-amber-200 via-pink-400 to-fuchsia-700 shadow-2xl">
                        <div className="rounded-[24px] bg-gradient-to-b from-[#5b1645] to-[#1d0722] px-5 py-5 text-white">
                            <div className="text-[11px] font-black tracking-[0.35em] text-pink-200/80 text-center">HOW TO PLAY</div>
                            <div className="mt-1 font-display font-extrabold text-2xl text-center">Tambola</div>
                            <div className="mt-4 flex flex-col gap-2.5">
                                {rows.map(([ic, t]) => (
                                    <div key={t} className="flex items-start gap-3">
                                        <span className="shrink-0 w-8 h-8 rounded-xl grid place-items-center text-base bg-white/10 border border-white/15">{ic}</span>
                                        <span className="text-[13px] leading-snug text-pink-50/90 pt-1">{t}</span>
                                    </div>
                                ))}
                            </div>
                            <button onClick={onClose} className="btn-primary w-full mt-5" style={{ background: 'linear-gradient(135deg,#f472b6,#db2777 55%,#9d174d)' }}>Play</button>
                        </div>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
}

// ── confetti + claim celebration ─────────────────────────────────
const CONFETTI = Array.from({ length: 30 }, (_, i) => {
    const a = (i / 30) * Math.PI * 2 + (i % 3) * 0.3;
    const r = 120 + (i * 37) % 110;
    return { dx: Math.cos(a) * r, dy: Math.sin(a) * r - 40, rot: (i * 67) % 360, c: ['#fde047', '#f472b6', '#60a5fa', '#4ade80', '#fb923c', '#c084fc'][i % 6], d: (i % 5) * 30, w: i % 2 ? 7 : 10 };
});

function Celebration({ data, onDone }) {
    useEffect(() => {
        if (!data) return undefined;
        const t = setTimeout(onDone, data.full ? 3000 : 2300);
        return () => clearTimeout(t);
    }, [data, onDone]);
    return (
        <AnimatePresence>
            {data && (
                <motion.div key={data.key} className="fixed inset-0 z-[80] grid place-items-center bg-[#12041a]/55" onClick={onDone}
                    initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    <div className="relative grid place-items-center">
                        <span className="tmb-rays absolute w-[340px] h-[340px] rounded-full" />
                        {CONFETTI.map((p, i) => (
                            <span key={i} className="tmb-confetti absolute rounded-[2px]"
                                style={{ width: p.w, height: p.w * 0.6, background: p.c, '--dx': `${p.dx}px`, '--dy': `${p.dy}px`, '--rot': `${p.rot + 360}deg`, animationDelay: `${p.d}ms` }} />
                        ))}
                        <motion.div initial={{ scale: 0.2, rotate: -20 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 320, damping: 14 }}
                            className="relative w-44 h-44 rounded-full grid place-items-center text-center"
                            style={{ background: 'radial-gradient(circle at 34% 28%, #fff7c2 0%, #fbbf24 35%, #b45309 100%)', boxShadow: '0 18px 40px rgba(0,0,0,0.5), inset 0 -8px 16px rgba(0,0,0,0.25), inset 0 6px 10px rgba(255,255,255,0.5)' }}>
                            <div className="absolute inset-3 rounded-full border-2 border-dashed border-amber-900/30" />
                            <div className="relative px-3">
                                <div className="text-3xl leading-none">{data.full ? '🏆' : '🎉'}</div>
                                <div className="mt-1.5 font-display font-black text-[22px] leading-none text-amber-950">{data.label}</div>
                                <div className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-amber-950/85 text-amber-200 px-2.5 py-1 text-sm font-black tabular-nums">
                                    +<Coins size={13} /> {fmt(data.prize)}
                                </div>
                            </div>
                        </motion.div>
                        <motion.div initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.2 }}
                            className="absolute -bottom-14 whitespace-nowrap font-display font-extrabold text-xl text-white" style={{ textShadow: '0 2px 8px rgba(0,0,0,0.6)' }}>
                            {data.full ? 'FULL HOUSE! You won!' : 'Claim accepted!'}
                        </motion.div>
                    </div>
                </motion.div>
            )}
        </AnimatePresence>
    );
}

// ── 1–90 board (memoised: only re-renders when a number is called) ──
const NumberBoard = memo(function NumberBoard({ drawnKey, current, mine }) {
    const set = new Set(drawnKey ? drawnKey.split(',').map(Number) : []);
    return (
        <div className="px-2.5 pb-3 grid grid-cols-10 gap-1">
            {Array.from({ length: 90 }, (_, i) => i + 1).map(n => {
                const on = set.has(n);
                const last = n === current;
                const onMine = mine.has(n);
                return (
                    <div key={n}
                        className={`relative h-7 rounded-md grid place-items-center text-[11px] font-black tabular-nums ${on ? 'text-[#3a1500]' : onMine ? 'text-pink-100/80 bg-pink-400/15' : 'text-white/35 bg-white/[0.05]'} ${last ? 'ring-2 ring-white ring-offset-1 ring-offset-[#2a0b2f]' : ''}`}
                        style={on ? { background: 'linear-gradient(180deg,#fde68a 0%,#f59e0b 100%)', boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.6), 0 1px 2px rgba(0,0,0,0.4)' } : undefined}>
                        {n}
                    </div>
                );
            })}
        </div>
    );
});

export default function GameRoom() {
    const { user, gameState, socket, myTickets, setMyTickets, roomCode, setRoomCode, setGameType } = useContext(AppContext);
    const navigate = useNavigate();
    const location = useLocation();
    const soloMode = new URLSearchParams(location.search).get('mode') === 'solo';
    const activeUser = useMemo(() => user || { id: 'solo-guest', name: 'You', avatar: 'a1', walletBalance: 100 }, [user]);
    const activeRoomCode = soloMode ? 'SOLO' : roomCode;

    const [soloRound, setSoloRound] = useState(() => (soloMode ? makeSoloRound(activeUser) : null));
    const [soloWallet, setSoloWallet] = useState(100);
    const [messages, setMessages] = useState([]);
    const [chatInput, setChatInput] = useState('');
    const [chatOpen, setChatOpen] = useState(false);
    const [unread, setUnread] = useState(0);
    const [boardOpen, setBoardOpen] = useState(false);
    const [copied, setCopied] = useState(false);
    const [dabs, setDabs] = useState({}); // ticketId -> numbers dabbed
    const [autoMark, setAutoMark] = useState(() => { try { return localStorage.getItem('tambola_automark') === '1'; } catch { return false; } });
    const [voiceOn, setVoiceOn] = useState(() => { try { return localStorage.getItem('tambola_voice') === '1'; } catch { return false; } });
    const [claiming, setClaiming] = useState(null);
    const [howOpen, setHowOpen] = useState(() => { try { return !localStorage.getItem(HOWTO_KEY); } catch { return false; } });
    const [celebrate, setCelebrate] = useState(null);
    const [endHidden, setEndHidden] = useState(null); // roundKey of a closed end card
    const [previewClaim, setPreviewClaim] = useState(null);
    // Hunch twist: guess whether the next ball is higher or lower than the current one.
    const [hunch, setHunch] = useState(null); // { base, pick: 'hi' | 'lo' }
    const [hunchStats, setHunchStats] = useState(HUNCH_ZERO);
    const [hunchBest, setHunchBest] = useState(() => { try { return +localStorage.getItem(HUNCH_BEST_KEY) || 0; } catch { return 0; } });

    const chatBoxRef = useRef(null);
    const chatOpenRef = useRef(chatOpen);
    const claimTimer = useRef(null);
    const hitStreak = useRef(0);
    const lastToCall = useRef({});
    useEffect(() => { chatOpenRef.current = chatOpen; }, [chatOpen]);

    const rawGs = useMemo(() => (soloMode ? (soloRound?.state || {}) : (gameState || {})), [soloMode, soloRound, gameState]);
    // Ignore a state left over from a previous room until this room's first update arrives.
    const fresh = !!activeRoomCode && rawGs.code === activeRoomCode;
    const gs = fresh ? rawGs : {};
    const rawDrawn = soloMode ? soloRound?.state?.drawnNumbers : gameState?.drawnNumbers;
    const rawWinners = soloMode ? soloRound?.state?.winners : gameState?.winners;
    const drawn = fresh && rawDrawn ? rawDrawn : NO_NUMBERS;
    const drawnSet = useMemo(() => new Set(fresh && rawDrawn ? rawDrawn : NO_NUMBERS), [fresh, rawDrawn]);
    const players = gs.players || [];
    const winners = fresh && rawWinners ? rawWinners : NO_WINNERS;
    const status = gs.status || 'waiting';
    const isHost = soloMode ? true : (!!activeUser && gs.hostId === activeUser.id);
    // Tickets in context can be left over from another room (left with the system back button).
    // A room can never hold more of my tickets than its collected coins pay for.
    const activeMyTickets = soloMode ? (soloRound?.myTickets || NO_NUMBERS) : myTickets;
    const ticketsValid = soloMode ? true : (fresh && (rawGs?.totalCollected || 0) >= (activeMyTickets?.length || 0) * TICKET_PRICE);
    const tickets = useMemo(() => (ticketsValid && activeMyTickets ? activeMyTickets : NO_NUMBERS), [ticketsValid, activeMyTickets]);
    const finished = status === 'finished';
    const lobby = status === 'waiting' && drawn.length === 0;
    const running = status === 'active' && !gs.isPaused;
    const wallet = soloMode ? soloWallet : (activeUser?.walletBalance || 0);
    const pot = gs.totalCollected || 0;
    const speed = gs.drawSpeed || 4000;
    const current = drawn[0];
    const recent = drawn.slice(1, 6);
    const myNums = useMemo(() => new Set(tickets.flatMap(ticketNums)), [tickets]);

    const leaveRoom = () => {
        try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
        if (!soloMode) setMyTickets?.([]); // tickets belong to this room only
        setRoomCode(null); setGameType(null); navigate('/');
    };

    useEffect(() => { if (!soloMode && (!user || !roomCode)) navigate('/'); }, [soloMode, user, roomCode, navigate]);
    useEffect(() => { window.scrollTo(0, 0); }, []);
    // Leaving the page any way (back button, gesture) drops this room's tickets.
    // The deferred check skips React StrictMode's instant unmount/remount.
    useEffect(() => {
        if (soloMode) return undefined;
        mountedRooms += 1;
        return () => {
            mountedRooms -= 1;
            setTimeout(() => { if (mountedRooms === 0) setMyTickets?.([]); }, 0);
        };
    }, [setMyTickets, soloMode]);
    useEffect(() => () => { try { window.speechSynthesis?.cancel(); } catch { /* ignore */ } }, []);

    // ── Solo mode number caller + AI bot claimer ──
    useEffect(() => {
        if (!soloMode || !soloRound || soloRound.state.status !== 'active' || soloRound.state.isPaused) return undefined;
        const t = setInterval(() => {
            setSoloRound((prev) => {
                if (!prev || prev.state.status !== 'active' || prev.state.isPaused) return prev;
                const used = new Set(prev.state.drawnNumbers);
                const pool = [];
                for (let n = 1; n <= 90; n++) if (!used.has(n)) pool.push(n);
                if (!pool.length) {
                    return { ...prev, state: { ...prev.state, status: 'finished', isPaused: true } };
                }
                const nextNum = pool[Math.floor(Math.random() * pool.length)];
                const nextDrawn = [nextNum, ...prev.state.drawnNumbers];
                const nextSet = new Set(nextDrawn);
                const nextWinners = { ...prev.state.winners };
                let prizePool = prev.state.prizePool;
                let nextStatus = prev.state.status;
                let paused = prev.state.isPaused;

                if (nextDrawn.length >= 5) {
                    let botClaimed = false;
                    for (const bot of SOLO_BOTS) {
                        if (botClaimed) break;
                        const bTix = prev.botTickets[bot.id] || [];
                        for (const c of CLAIMS) {
                            if (nextWinners[c.id]) continue;
                            const hasIt = bTix.some(tk => missingFor(c.id, tk, n => nextSet.has(n)) === 0);
                            if (hasIt && (c.id === 'fullHouse' || Math.random() < 0.72)) {
                                nextWinners[c.id] = { userId: bot.id, name: bot.name };
                                prizePool = Math.max(0, prizePool - prev.state.totalCollected * c.pct);
                                if (c.id === 'fullHouse') { nextStatus = 'finished'; paused = true; }
                                botClaimed = true;
                                break;
                            }
                        }
                    }
                }
                return {
                    ...prev,
                    state: {
                        ...prev.state,
                        drawnNumbers: nextDrawn,
                        winners: nextWinners,
                        prizePool,
                        status: nextStatus,
                        isPaused: paused,
                    },
                };
            });
        }, soloRound.state.drawSpeed || 3500);
        return () => clearInterval(t);
    }, [soloMode, soloRound?.state?.status, soloRound?.state?.isPaused, soloRound?.state?.drawSpeed]); // eslint-disable-line react-hooks/exhaustive-deps

    // ── end of round: SV Pulse report exactly once, only for a round we watched live ──
    const sawLive = useRef(false);
    useEffect(() => { if (fresh && status !== 'finished') sawLive.current = true; }, [fresh, status]);
    const fullHouseBy = winners.fullHouse?.userId;
    useEffect(() => {
        if (!fullHouseBy || !activeUser || !sawLive.current) return;
        sawLive.current = false;
        const mine = CLAIMS.filter(c => winners[c.id]?.userId === activeUser.id).length;
        if (!tickets.length && !mine) return; // spectators don't score
        const won = fullHouseBy === activeUser.id;
        reportGame(won ? 'win' : 'lose', { bonus: mine * 15 });
        setTimeout(() => playSound(won ? 'win' : 'lose'), won ? 400 : 0);
    }, [fullHouseBy]); // eslint-disable-line react-hooks/exhaustive-deps

    // ── claim celebration: compare winners with the last set we saw ──
    const winnersSig = fresh ? CLAIMS.map(c => winners[c.id]?.userId || '').join('|') : null;
    const prevWinnersSigRef = useRef(winnersSig);
    useEffect(() => {
        const prevSig = prevWinnersSigRef.current;
        prevWinnersSigRef.current = winnersSig;
        if (!prevSig || !winnersSig || prevSig === winnersSig || !activeUser) return;
        const before = prevSig.split('|');
        CLAIMS.forEach((c, i) => {
            if (before[i] || !winners[c.id]) return;
            setClaiming(cur => (cur === c.id ? null : cur));
            if (winners[c.id].userId === activeUser.id) {
                setCelebrate({ key: `${c.id}-${drawn.length}`, label: c.label, prize: (gs.totalCollected || 0) * c.pct, full: c.id === 'fullHouse' });
            }
        });
    }, [winnersSig]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        if (celebrate) playSound('combo', { shakeScreen: celebrate.full });
    }, [celebrate?.key]); // eslint-disable-line react-hooks/exhaustive-deps
    const endCelebrate = useCallback(() => setCelebrate(null), []);

    // The end card can be closed per round; a new round (or new winner) shows it again.
    const roundKey = `${drawn.length}|${winners.fullHouse?.userId || ''}`;
    const endClosed = endHidden === roundKey;

    // ── Chat ──
    useEffect(() => {
        if (!socket || soloMode) return undefined;
        const onMsg = (msg) => {
            setMessages(prev => [...prev.slice(-49), msg]);
            if (!chatOpenRef.current) setUnread(u => u + 1);
        };
        socket.on('chatMessage', onMsg);
        return () => socket.off('chatMessage', onMsg);
    }, [socket, soloMode]);

    useEffect(() => {
        const box = chatBoxRef.current;
        if (box) box.scrollTop = box.scrollHeight;
    }, [messages, chatOpen]);

    // ── New number called → resolve the Hunch made on the previous ball ──
    const hunchRef = useRef(hunch);
    const hunchStatsRef = useRef(hunchStats);
    useEffect(() => { hunchRef.current = hunch; }, [hunch]);
    useEffect(() => { hunchStatsRef.current = hunchStats; }, [hunchStats]);
    const prevCurrentHunchRef = useRef(current);
    useEffect(() => {
        const prev = prevCurrentHunchRef.current;
        prevCurrentHunchRef.current = current;
        if (current === prev) return undefined;
        const t = setTimeout(() => {
            if (current == null) {
                setHunch(null);
                if (drawn.length === 0) setHunchStats(HUNCH_ZERO);
                return;
            }
            const h = hunchRef.current;
            if (h && prev != null && h.base === prev) {
                const ok = h.pick === 'hi' ? current > prev : current < prev;
                const streak = ok ? hunchStatsRef.current.streak + 1 : 0;
                setHunchStats(s => ({ streak, right: s.right + (ok ? 1 : 0), total: s.total + 1, last: { ok, id: `${current}-${drawn.length}` } }));
                setHunchBest(b => Math.max(b, streak));
            }
        }, 0);
        return () => clearTimeout(t);
    }, [current, drawn.length]);
    useEffect(() => { if (hunchBest) { try { localStorage.setItem(HUNCH_BEST_KEY, String(hunchBest)); } catch { /* ignore */ } } }, [hunchBest]);

    // ── New number called → sound, caller voice, auto-dab tick ──
    const prevCurrent = useRef(current);
    useEffect(() => {
        const prev = prevCurrent.current;
        prevCurrent.current = current;
        if (current == null || current === prev) return;
        if (prev == null && drawn.length > 1) return; // just joined mid-round: stay quiet
        playSound('draw', { shakeScreen: false });
        if (voiceOn) {
            try {
                const s = window.speechSynthesis;
                if (s) { s.cancel(); const u = new SpeechSynthesisUtterance(`${callLine(current)}. ${current}`); u.rate = 1.02; s.speak(u); }
            } catch { /* no speech on this device */ }
        }
        if (autoMark && myNums.has(current)) setTimeout(() => playSound('mark', { shakeScreen: false, haptic: false }), 380);
        // rush: consecutive balls that land on my tickets climb in pitch
        if (tickets.length) {
            if (myNums.has(current)) {
                hitStreak.current += 1;
                const k = hitStreak.current;
                setTimeout(() => {
                    comboSound(Math.min(8, k + 1), { base: 659.25 });
                    if (k >= 3) burst(window.innerWidth / 2, window.innerHeight * 0.34, { count: 10 + k * 4, spread: 70 + k * 10 });
                    if (k >= 2) popText(k >= 4 ? `HOT STREAK ×${k}` : `Hit! ×${k}`, { y: window.innerHeight * 0.34, size: 24 + Math.min(14, k * 3), tone: k >= 4 ? 'gold' : 'pink', duration: 0.9 });
                }, 420);
            } else {
                hitStreak.current = 0;
            }
        }
        if (hunchStats.last?.ok && hunchStats.streak >= 3) setTimeout(() => playSound('coin', { shakeScreen: false }), 250);
    }, [current]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => { try { localStorage.setItem('tambola_automark', autoMark ? '1' : '0'); } catch { /* ignore */ } }, [autoMark]);
    useEffect(() => { try { localStorage.setItem('tambola_voice', voiceOn ? '1' : '0'); } catch { /* ignore */ } }, [voiceOn]);

    // ── marks + claim readiness ──
    const ticketMarks = useMemo(() => tickets.map((t, i) => {
        const id = t.ticketId || `t${i}`;
        if (autoMark) return ticketNums(t).filter(n => drawnSet.has(n));
        return (dabs[id] || []).filter(n => drawnSet.has(n));
    }), [tickets, autoMark, dabs, drawnSet]);

    const claimInfo = useMemo(() => {
        const out = {};
        CLAIMS.forEach(c => {
            let ready = false, toCall = Infinity;
            tickets.forEach((t, i) => {
                const marks = new Set(ticketMarks[i]);
                if (missingFor(c.id, t, n => marks.has(n)) === 0) ready = true;
                toCall = Math.min(toCall, missingFor(c.id, t, n => drawnSet.has(n)));
            });
            out[c.id] = { ready, toCall: tickets.length ? toCall : null };
        });
        return out;
    }, [tickets, ticketMarks, drawnSet]);

    // anticipation + near-miss: 'ONE TO GO' when Full House is one ball away,
    // 'SO CLOSE' when someone else takes a prize you were one ball from
    useEffect(() => {
        if (!tickets.length || finished || lobby) { lastToCall.current = {}; return; }
        const prev = lastToCall.current;
        const fh = claimInfo.fullHouse;
        if (fh && !winners.fullHouse && fh.toCall === 1 && prev.fullHouse > 1) {
            comboSound(7, { base: 523.25 });
            popText('ONE TO GO!', { y: window.innerHeight * 0.3, size: 40, tone: 'gold', duration: 1.2 });
        }
        const next = {};
        CLAIMS.forEach((c) => { next[c.id] = claimInfo[c.id]?.toCall ?? Infinity; });
        lastToCall.current = next;
    }, [claimInfo, tickets.length, finished, lobby, winners.fullHouse]);
    const winnersKey = CLAIMS.map((c) => winners[c.id]?.userId || '').join('|');
    const prevWinnersKey = useRef(winnersKey);
    useEffect(() => {
        const before = prevWinnersKey.current.split('|');
        prevWinnersKey.current = winnersKey;
        if (!activeUser || !tickets.length) return;
        CLAIMS.forEach((c, i) => {
            const w = winners[c.id];
            if (before[i] || !w || w.userId === activeUser.id) return;
            const away = lastToCall.current[c.id];
            if (away != null && away <= 1) nearMiss(window.innerWidth / 2, window.innerHeight * 0.32);
        });
    }, [winnersKey]); // eslint-disable-line react-hooks/exhaustive-deps

    const dab = useCallback((id, n) => {
        setDabs(prev => (prev[id]?.includes(n) ? prev : { ...prev, [id]: [...(prev[id] || []), n] }));
    }, []);
    const dabHandlers = useMemo(() => tickets.map((t, i) => (n) => dab(t.ticketId || `t${i}`, n)), [tickets, dab]);

    // ── actions (socket events online, local simulation in soloMode) ──
    const buyTicket = () => {
        if (soloMode) {
            if (soloWallet < TICKET_PRICE || tickets.length >= MAX_TICKETS) return;
            setSoloWallet(w => w - TICKET_PRICE);
            setSoloRound(prev => prev ? {
                ...prev,
                myTickets: [...prev.myTickets, generateLocalTicket(prev.myTickets.length + 11)],
                state: { ...prev.state, prizePool: prev.state.prizePool + TICKET_PRICE, totalCollected: prev.state.totalCollected + TICKET_PRICE },
            } : prev);
            playSound('coin', { shakeScreen: false });
            return;
        }
        socket.emit('buyTicket', { userId: activeUser.id, roomCode });
    };
    const claim = (claimType) => {
        if (claiming) return;
        if (soloMode) {
            if (winners[claimType] || !claimInfo[claimType]?.ready) return;
            const c = CLAIMS.find(x => x.id === claimType);
            const prize = (gs.totalCollected || 0) * (c?.pct || 0);
            setSoloWallet(w => w + prize);
            setSoloRound(prev => {
                if (!prev || prev.state.winners[claimType]) return prev;
                const nextWinners = { ...prev.state.winners, [claimType]: { userId: activeUser.id, name: activeUser.name } };
                const isFull = claimType === 'fullHouse';
                return {
                    ...prev,
                    state: {
                        ...prev.state,
                        winners: nextWinners,
                        prizePool: Math.max(0, prev.state.prizePool - prize),
                        status: isFull ? 'finished' : prev.state.status,
                        isPaused: isFull ? true : prev.state.isPaused,
                    },
                };
            });
            playSound('coin');
            return;
        }
        setClaiming(claimType);
        playSound('tap', { shakeScreen: false });
        socket.emit('claimWin', { userId: activeUser.id, roomCode, claimType });
        clearTimeout(claimTimer.current);
        claimTimer.current = setTimeout(() => setClaiming(null), 2500);
    };
    useEffect(() => () => clearTimeout(claimTimer.current), []);
    const toggleDraw = () => {
        if (soloMode) {
            setSoloRound(prev => prev ? { ...prev, state: { ...prev.state, status: 'active', isPaused: !prev.state.isPaused } } : prev);
            return;
        }
        if (gs.isPaused) socket.emit('resumeDraw', { userId: activeUser.id, roomCode });
        else socket.emit('pauseDraw', { userId: activeUser.id, roomCode });
    };
    const setSpeed = (ms) => {
        if (soloMode) {
            setSoloRound(prev => prev ? { ...prev, state: { ...prev.state, drawSpeed: ms } } : prev);
            return;
        }
        socket.emit('changeSpeed', { roomCode, userId: activeUser.id, speed: ms });
    };
    const restart = () => {
        if (soloMode) {
            setDabs({});
            setEndHidden(null);
            setSoloRound(makeSoloRound(activeUser));
            return;
        }
        socket.emit('restartGame', { roomCode, userId: activeUser.id });
    };
    const sendChat = (e) => {
        e.preventDefault();
        if (!chatInput.trim()) return;
        socket.emit('sendChatMessage', { roomCode, userId: activeUser.id, message: chatInput });
        setChatInput('');
    };
    const sendEmoji = (emoji) => { if (!soloMode) socket.emit('sendEmoji', { roomCode, userId: activeUser.id, emoji }); };
    const pickHunch = (pick) => {
        if (current == null) return;
        playSound('pop', { shakeScreen: false });
        setHunch({ base: current, pick });
    };
    const closeHow = () => { setHowOpen(false); try { localStorage.setItem(HOWTO_KEY, '1'); } catch { /* ignore */ } };

    const copyCode = async () => {
        if (soloMode) return;
        try { await navigator.clipboard.writeText(roomCode); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* ignore */ }
    };
    const shareCode = async () => {
        const text = `Join my Tambola room on SV Game Zone! Room code: ${roomCode}`;
        if (navigator.share) {
            try { await navigator.share({ title: 'Tambola', text }); return; } catch { /* cancelled */ }
        }
        copyCode();
    };

    if (!activeRoomCode || (!soloMode && !user)) return null;

    const colorOf = (id) => PLAYER_COLORS[Math.max(0, players.findIndex(p => p.id === id)) % PLAYER_COLORS.length];
    const playerOf = (id) => players.find(p => p.id === id);
    const winsOf = (id) => CLAIMS.filter(c => winners[c.id]?.userId === id);
    const canBuy = tickets.length < MAX_TICKETS && !finished && wallet >= TICKET_PRICE;
    const fullHouse = winners.fullHouse;
    const myHaul = CLAIMS.filter(c => winners[c.id]?.userId === activeUser.id).reduce((s, c) => s + pot * c.pct, 0);
    const host = playerOf(gs.hostId);

    // Hunch odds from the balls still in the machine
    let hiLeft = 0, loLeft = 0;
    if (current != null) for (let n = 1; n <= 90; n++) if (!drawnSet.has(n)) { if (n > current) hiLeft++; else loLeft++; }
    const hiPct = hiLeft + loLeft ? Math.round((hiLeft / (hiLeft + loLeft)) * 100) : 0;
    const hunchOpen = status === 'active' && current != null && drawn.length < 90;
    const onMyTicket = current != null && myNums.has(current);

    const statusText = !fresh
        ? 'Connecting to the room…'
        : finished
            ? (fullHouse ? (fullHouse.userId === activeUser.id ? 'Full House! You won the round 🎉' : `Full House by ${fullHouse.name}`) : 'All 90 numbers called')
            : lobby
                ? (soloMode ? 'Grab extra tickets or tap Start calling!' : isHost ? (players.length < 2 ? `Share code ${roomCode} so friends can join` : 'Everyone ready? Tap Start calling') : `Waiting for ${host?.name || 'the host'} to start calling…`)
                : gs.isPaused
                    ? (drawn.length ? 'Calling paused by the host' : 'Get ready — the first ball is coming')
                    : !tickets.length ? 'Buy a ticket to join this round'
                        : onMyTicket && !autoMark && !ticketMarks.some(m => m.includes(current)) ? `${current} is on your ticket — dab it!`
                            : autoMark ? 'Auto-dab is on — watch the claim buttons' : 'Tap called numbers on your tickets to dab them';

    const showEnd = finished && !endClosed && !celebrate;

    return (
        <div className="relative isolate min-h-screen w-full overflow-x-hidden text-white pb-[max(env(safe-area-inset-bottom),14px)]">
            <style>{`
                @keyframes tmbDrift { 0%,100% { transform: translate3d(0,0,0) scale(1); } 50% { transform: translate3d(40px,30px,0) scale(1.08); } }
                @keyframes tmbHalo { 0% { transform: scale(0.8); opacity: 0.75; } 100% { transform: scale(1.75); opacity: 0; } }
                @keyframes tmbBreathe { 0%,100% { transform: scale(1); } 50% { transform: scale(1.04); } }
                @keyframes tmbGlow { 0%,100% { opacity: 0.35; } 50% { opacity: 0.9; } }
                @keyframes tmbFloat { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-5px); } }
                @keyframes tmbTimer { 0% { transform: scaleX(1); } 100% { transform: scaleX(0); } }
                @keyframes tmbRays { 0% { transform: rotate(0) scale(0.6); opacity: 0; } 20% { opacity: 1; } 100% { transform: rotate(160deg) scale(1.1); opacity: 0.85; } }
                @keyframes tmbConfetti { 0% { transform: translate(0,0) rotate(0); opacity: 1; } 100% { transform: translate(var(--dx), calc(var(--dy) + 160px)) rotate(var(--rot)); opacity: 0; } }
                @keyframes tmbStamp { 0% { transform: scale(1.8) rotate(-14deg); opacity: 0; } 60% { transform: scale(0.92) rotate(2deg); opacity: 1; } 100% { transform: scale(1) rotate(0); opacity: 1; } }
                @keyframes tmbShine { 0% { transform: translateX(-120%) skewX(-20deg); } 60%,100% { transform: translateX(220%) skewX(-20deg); } }
                @keyframes tmbPop { 0% { transform: translateY(6px) scale(0.6); opacity: 0; } 25% { transform: translateY(0) scale(1.1); opacity: 1; } 80% { transform: translateY(-4px) scale(1); opacity: 1; } 100% { transform: translateY(-10px) scale(0.95); opacity: 0; } }
                @keyframes tmbFlame { 0%,100% { transform: scale(1) rotate(-3deg); } 50% { transform: scale(1.15) rotate(3deg); } }
                .tmb-drift { animation: tmbDrift 22s ease-in-out infinite; will-change: transform; }
                .tmb-halo { animation: tmbHalo 0.9s ease-out both; }
                .tmb-ready { animation: tmbBreathe 1.4s ease-in-out infinite; }
                .tmb-glow { animation: tmbGlow 1.4s ease-in-out infinite; }
                .tmb-float { animation: tmbFloat 3s ease-in-out infinite; }
                .tmb-timer { transform-origin: left center; animation-name: tmbTimer; animation-timing-function: linear; animation-fill-mode: both; }
                .tmb-rays { background: repeating-conic-gradient(from 0deg, rgba(253,224,71,0.28) 0 10deg, transparent 10deg 24deg); animation: tmbRays 2.4s cubic-bezier(.2,.8,.3,1) both; -webkit-mask: radial-gradient(circle, #000 30%, transparent 70%); mask: radial-gradient(circle, #000 30%, transparent 70%); }
                .tmb-confetti { animation: tmbConfetti 1.6s cubic-bezier(.15,.7,.35,1) both; }
                .tmb-stamp { animation: tmbStamp 0.5s cubic-bezier(.2,1.4,.4,1) both; }
                .tmb-shine { animation: tmbShine 2.2s ease-in-out infinite; }
                .tmb-pop { animation: tmbPop 1.4s ease-out both; }
                .tmb-flame { animation: tmbFlame 0.8s ease-in-out infinite; display: inline-block; }
            `}</style>
            <Backdrop />
            <EmojiOverlay />
            <HowToCard open={howOpen} onClose={closeHow} />
            <Celebration data={celebrate} onDone={endCelebrate} />

            <div className="w-full max-w-xl mx-auto px-3 flex flex-col gap-3">
                {/* ── Header ── */}
                <header className="flex items-center gap-2 pt-[max(env(safe-area-inset-top),10px)]">
                    <button onClick={leaveRoom} className="p-2.5 rounded-xl bg-white/10 border border-white/15 active:scale-95 transition-transform" aria-label="Leave room"><ArrowLeft size={20} /></button>
                    <div className="flex-1 min-w-0">
                        <div className="font-display font-extrabold text-lg leading-none">Tambola <span className="text-pink-200/70 font-bold text-sm">{soloMode ? 'vs Bots' : 'Housie'}</span></div>
                        {soloMode ? (
                            <div className="mt-1 text-[11px] font-bold text-pink-200/80">Offline Practice · 3 AI rivals</div>
                        ) : (
                            <button onClick={copyCode} className="mt-1 inline-flex items-center gap-1.5 text-[11px] text-pink-200/90 font-mono tracking-[0.25em] min-h-[24px]" aria-label="Copy room code">
                                {roomCode} {copied ? <Check size={12} /> : <Copy size={12} />}
                            </button>
                        )}
                    </div>
                    <button onClick={() => setHowOpen(true)} className="w-10 h-10 rounded-xl grid place-items-center bg-white/10 border border-white/15 active:scale-95 transition-transform" aria-label="How to play"><HelpCircle size={18} /></button>
                    <div className="flex items-center gap-1.5 pl-1.5 pr-3 h-10 rounded-full bg-gradient-to-b from-amber-300/20 to-amber-500/10 border border-amber-300/40" title="Your coins">
                        <span className="w-6 h-6 rounded-full grid place-items-center bg-gradient-to-br from-yellow-200 to-amber-500 shadow-inner"><Coins size={13} className="text-amber-900" /></span>
                        <motion.span key={wallet} initial={{ scale: 1.35, color: '#fff' }} animate={{ scale: 1, color: '#fde68a' }} transition={{ type: 'spring', stiffness: 400, damping: 15 }}
                            className="font-black tabular-nums inline-block">{fmt(wallet)}</motion.span>
                    </div>
                </header>

                {/* ── Lobby: room code (online only) ── */}
                {lobby && !soloMode && (
                    <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
                        className="relative rounded-3xl p-4 text-center bg-gradient-to-b from-white/[0.13] to-white/[0.04] border border-white/15 shadow-[0_18px_40px_-14px_rgba(0,0,0,0.8)] overflow-hidden">
                        <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-80 h-48 rounded-full pointer-events-none" style={{ background: 'radial-gradient(ellipse, rgba(236,72,153,0.35), transparent 70%)' }} />
                        <div className="relative text-[11px] font-bold uppercase tracking-[0.25em] text-pink-200/80">Room code</div>
                        <div className="relative mt-2 flex justify-center gap-1.5">
                            {roomCode.split('').map((ch, i) => (
                                <motion.span key={i} initial={{ y: -14, opacity: 0, rotate: -8 }} animate={{ y: 0, opacity: 1, rotate: 0 }} transition={{ delay: i * 0.05, type: 'spring', stiffness: 420, damping: 16 }}
                                    className="w-11 h-12 rounded-xl grid place-items-center font-mono font-black text-2xl bg-gradient-to-b from-white to-pink-100 text-[#3a0f36] shadow-[0_4px_0_#be185d,0_8px_14px_rgba(0,0,0,0.35)]">{ch}</motion.span>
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
                        <div className="relative mt-3 flex items-center justify-center gap-2">
                            <div className="flex -space-x-2">
                                {players.slice(0, 6).map(p => (
                                    <motion.span key={p.id} initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 18 }} className="rounded-full">
                                        <Avatar p={p} color={colorOf(p.id)} size={28} />
                                    </motion.span>
                                ))}
                            </div>
                            <span className="text-xs text-pink-100/75 font-semibold">{players.length} {players.length === 1 ? 'player' : 'players'} in the room</span>
                        </div>
                    </motion.section>
                )}

                {/* ── Caller stage ── */}
                {!lobby && fresh && (
                    <section className="relative rounded-3xl p-3 bg-gradient-to-b from-[#34103a] to-[#1a0820] border border-pink-300/20 shadow-[0_18px_40px_-14px_rgba(0,0,0,0.85)] overflow-hidden">
                        <div className="absolute -top-24 -left-16 w-64 h-64 rounded-full pointer-events-none" style={{ background: current ? `radial-gradient(circle, color-mix(in srgb, ${ballColor(current)} 40%, transparent), transparent 65%)` : 'none', transition: 'background .4s' }} />
                        <div className="relative flex items-center gap-2">
                            {/* 3D Glass Mixing Drum */}
                            <TambolaDrum active={running} current={current} size={62} />

                            {/* ball + progress ring */}
                            <div className="relative grid place-items-center shrink-0" style={{ width: 94, height: 94 }}>
                                <svg viewBox="0 0 124 124" className="absolute inset-0 -rotate-90" aria-hidden>
                                    <circle cx="62" cy="62" r="59" fill="rgba(0,0,0,0.3)" stroke="rgba(255,255,255,0.08)" strokeWidth="4" />
                                    <circle cx="62" cy="62" r="59" fill="none" stroke="url(#tmbRing)" strokeWidth="4" strokeLinecap="round"
                                        strokeDasharray={370.7} strokeDashoffset={370.7 * (1 - drawn.length / 90)} style={{ transition: 'stroke-dashoffset .6s cubic-bezier(.2,1,.3,1)' }} />
                                    <defs><linearGradient id="tmbRing" x1="0" x2="1"><stop offset="0" stopColor="#f9a8d4" /><stop offset="1" stopColor="#fbbf24" /></linearGradient></defs>
                                </svg>
                                <AnimatePresence mode="popLayout" initial={false}>
                                    {current ? (
                                        <motion.div key={current} className="relative"
                                            initial={{ y: -90, scale: 0.5, rotate: -200, opacity: 0 }}
                                            animate={{ y: 0, scale: [0.5, 1.12, 0.94, 1], rotate: 0, opacity: 1 }}
                                            exit={{ x: 60, y: 30, scale: 0.3, opacity: 0, transition: { duration: 0.25 } }}
                                            transition={{ type: 'spring', stiffness: 300, damping: 17, scale: { duration: 0.55, times: [0, 0.55, 0.8, 1] } }}>
                                            <span className="tmb-halo absolute inset-0 rounded-full border-4 pointer-events-none" style={{ borderColor: ballColor(current) }} />
                                            {onMyTicket && <span className="tmb-glow absolute -inset-1.5 rounded-full border-[3px] border-amber-300 pointer-events-none" />}
                                            <Ball n={current} size={78} />
                                        </motion.div>
                                    ) : (
                                        <motion.span key="none" className="text-[34px] tmb-float" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>🎱</motion.span>
                                    )}
                                </AnimatePresence>
                            </div>
                            <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-1.5">
                                    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-black uppercase tracking-widest ${finished ? 'bg-slate-500/30 text-slate-200' : running ? 'bg-emerald-400/20 text-emerald-300' : 'bg-amber-400/20 text-amber-200'}`}>
                                        <span className={`w-1.5 h-1.5 rounded-full ${finished ? 'bg-slate-300' : running ? 'bg-emerald-400 tmb-glow' : 'bg-amber-300'}`} />
                                        {finished ? 'Over' : running ? 'Live' : 'Paused'}
                                    </span>
                                    <span className="text-[11px] text-pink-100/70 font-bold tabular-nums">{drawn.length}/90</span>
                                    <button onClick={() => { setVoiceOn(v => !v); try { window.speechSynthesis?.cancel(); } catch { /* ignore */ } }}
                                        className={`ml-auto w-8 h-8 -my-1 rounded-xl grid place-items-center border ${voiceOn ? 'bg-pink-400/25 border-pink-300/50 text-pink-100' : 'bg-white/5 border-white/10 text-white/45'}`}
                                        aria-label={voiceOn ? 'Turn caller voice off' : 'Turn caller voice on'} aria-pressed={voiceOn}>
                                        {voiceOn ? <Volume2 size={15} /> : <VolumeX size={15} />}
                                    </button>
                                </div>
                                <AnimatePresence mode="wait" initial={false}>
                                    <motion.div key={current || 'none'} initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -10 }} transition={{ duration: 0.2 }}
                                        className="mt-1 text-[12px] font-bold text-pink-50 leading-tight line-clamp-2 min-h-[28px]">
                                        {current ? callLine(current) : 'First ball coming up…'}
                                    </motion.div>
                                </AnimatePresence>
                                <div className="mt-0.5 text-[10px] font-bold uppercase tracking-[0.16em] text-pink-200/55">Last called</div>
                                <div className="mt-1 flex gap-1 h-7 items-center">
                                    <AnimatePresence initial={false} mode="popLayout">
                                        {recent.map(n => (
                                            <motion.div key={n} layout initial={{ scale: 0, opacity: 0, x: -16 }} animate={{ scale: 1, opacity: 1, x: 0 }} exit={{ scale: 0, opacity: 0 }}
                                                transition={{ type: 'spring', stiffness: 420, damping: 24 }} className="relative">
                                                <Ball n={n} size={24} />
                                                {myNums.has(n) && <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-amber-300 border border-amber-900/40" />}
                                            </motion.div>
                                        ))}
                                    </AnimatePresence>
                                    {recent.length === 0 && <span className="text-xs text-pink-100/50 self-center">—</span>}
                                </div>
                            </div>
                        </div>

                        {/* Hunch twist */}
                        {(hunchOpen || hunchStats.total > 0) && (
                            <div className="relative mt-3 flex items-center gap-2 rounded-2xl bg-black/25 border border-white/10 p-1.5">
                                <div className="pl-1.5 leading-tight shrink-0">
                                    <div className="text-[11px] font-black uppercase tracking-[0.16em] text-fuchsia-200">🔮 Hunch</div>
                                    <div className="text-[11px] text-pink-100/60 tabular-nums">best {hunchBest}</div>
                                </div>
                                {hunchOpen ? (
                                    <div className="flex-1 grid grid-cols-2 gap-1.5">
                                        {[['hi', 'Higher', hiPct], ['lo', 'Lower', 100 - hiPct]].map(([k, label, p]) => {
                                            const Icon = k === 'hi' ? ArrowUp : ArrowDown;
                                            const on = hunch?.base === current && hunch?.pick === k;
                                            const locked = hunch?.base === current && !on;
                                            return (
                                                <button key={k} onClick={() => pickHunch(k)} disabled={locked || on} data-fx="off"
                                                    className={`h-11 rounded-xl flex items-center justify-center gap-1 text-[12px] font-extrabold transition-transform active:scale-95 border ${on ? (k === 'hi' ? 'bg-emerald-400 text-emerald-950 border-emerald-200' : 'bg-sky-400 text-sky-950 border-sky-200') : locked ? 'bg-white/[0.03] border-white/5 text-white/30' : 'bg-white/[0.08] border-white/15 text-white'}`}>
                                                    <Icon size={14} strokeWidth={3} /> {label}
                                                    <span className={`text-[11px] font-bold tabular-nums ${on ? 'opacity-70' : 'text-pink-100/55'}`}>{p}%</span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                ) : (
                                    <div className="flex-1 text-[12px] text-pink-100/70">{hunchStats.right}/{hunchStats.total} hunches right this round</div>
                                )}
                                <div className="relative w-12 shrink-0 text-center">
                                    <span className={`text-lg ${hunchStats.streak >= 3 ? 'tmb-flame' : ''}`} style={{ filter: hunchStats.streak ? 'none' : 'grayscale(1) opacity(0.4)' }}>🔥</span>
                                    <span className="block -mt-1 text-[12px] font-black tabular-nums text-amber-200">×{hunchStats.streak}</span>
                                    {hunchStats.last && (
                                        <span key={hunchStats.last.id} className={`tmb-pop absolute -top-5 left-1/2 -ml-8 w-16 text-[11px] font-black ${hunchStats.last.ok ? 'text-emerald-300' : 'text-rose-300'}`}>
                                            {hunchStats.last.ok ? '✓ Right!' : '✗ Missed'}
                                        </span>
                                    )}
                                </div>
                            </div>
                        )}

                        {/* next-call timer */}
                        {running && current != null && (
                            <div className="relative mt-2.5 h-1 rounded-full bg-white/10 overflow-hidden" aria-hidden>
                                <span key={current} className="tmb-timer absolute inset-0 rounded-full bg-gradient-to-r from-pink-400 to-amber-300" style={{ animationDuration: `${speed}ms` }} />
                            </div>
                        )}
                    </section>
                )}

                {!fresh && (
                    <div className="rounded-3xl p-8 grid place-items-center bg-white/[0.05] border border-white/10">
                        <span className="text-4xl tmb-float">🎱</span>
                    </div>
                )}

                {/* Status line */}
                <AnimatePresence mode="wait" initial={false}>
                    <motion.div key={statusText} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}
                        className={`text-center text-sm font-bold -mt-1 ${finished ? 'text-amber-200' : statusText.includes('dab it') ? 'text-amber-300' : running ? 'text-emerald-300' : 'text-pink-100/85'}`}>
                        {statusText}
                    </motion.div>
                </AnimatePresence>

                {/* ── Host controls ── */}
                {isHost && fresh && (
                    <section className="rounded-2xl p-3 bg-gradient-to-b from-amber-300/[0.12] to-amber-500/[0.04] border border-amber-300/35">
                        <div className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-[0.2em] text-amber-200">
                            <Crown size={13} /> Host controls
                        </div>
                        {finished ? (
                            <button onClick={restart} className="btn-primary w-full mt-2.5" style={{ background: 'linear-gradient(135deg,#fbbf24,#d97706)', color: '#3a1d00' }}>
                                <RotateCcw size={18} /> Play again
                            </button>
                        ) : (
                            <div className="mt-2.5 flex items-stretch gap-2">
                                <button onClick={toggleDraw}
                                    className={`btn-primary !px-4 shrink-0 ${gs.isPaused && !drawn.length ? 'tmb-ready' : ''}`}
                                    style={{ background: gs.isPaused ? 'linear-gradient(135deg,#34d399,#059669)' : 'linear-gradient(135deg,#fb7185,#e11d48)' }}>
                                    {gs.isPaused ? <><Play size={18} fill="currentColor" /> {drawn.length ? 'Resume' : 'Start calling'}</> : <><Pause size={18} fill="currentColor" /> Pause</>}
                                </button>
                                <div className="flex-1 min-w-0 rounded-2xl bg-black/25 border border-white/10 p-1 grid grid-cols-3 gap-1" role="radiogroup" aria-label="Calling speed">
                                    {SPEEDS.map(s => {
                                        const on = speed === s.ms;
                                        return (
                                            <button key={s.ms} onClick={() => setSpeed(s.ms)} role="radio" aria-checked={on}
                                                className={`rounded-xl text-[11px] font-bold leading-tight flex flex-col items-center justify-center min-h-[44px] transition-colors ${on ? 'bg-amber-300 text-amber-950 shadow' : 'text-amber-100/70'}`}>
                                                {s.label}<span className="opacity-70 font-semibold">{s.ms / 1000}s</span>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        )}
                    </section>
                )}

                {/* ── Prize claims ── */}
                {fresh && (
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
                                const info = claimInfo[c.id];
                                const isReady = !w && info.ready && !finished && !lobby;
                                const mine = w?.userId === activeUser.id;
                                const busy = claiming === c.id;
                                const needDab = !w && !isReady && info.toCall === 0 && !finished;
                                const oneAway = !w && !isReady && info.toCall === 1 && !finished;
                                const wp = w && playerOf(w.userId);
                                return (
                                    <button key={c.id} onClick={() => claim(c.id)} disabled={!isReady || busy} data-fx="off"
                                        onMouseEnter={() => setPreviewClaim(c.id)}
                                        onMouseLeave={() => setPreviewClaim(null)}
                                        onTouchStart={() => setPreviewClaim(c.id)}
                                        onTouchEnd={() => setPreviewClaim(null)}
                                        aria-label={w ? `${c.label} won by ${mine ? 'you' : w.name}` : isReady ? `Claim ${c.label}` : c.label}
                                        className={`relative rounded-2xl px-1.5 py-2 min-h-[62px] text-center overflow-hidden transition-transform active:scale-95 ${w
                                            ? mine ? 'bg-gradient-to-b from-amber-300/35 to-amber-500/15 border border-amber-300/70' : 'bg-white/[0.04] border border-white/10'
                                            : isReady ? 'tmb-ready bg-gradient-to-b from-amber-200 via-amber-300 to-amber-500 text-amber-950 border border-amber-100 shadow-[0_6px_18px_-6px_rgba(251,191,36,0.95)]'
                                                : needDab ? 'bg-amber-300/10 border border-dashed border-amber-300/60'
                                                    : oneAway ? 'bg-pink-400/10 border border-pink-300/50' : 'bg-white/[0.07] border border-white/10'}`}>
                                        {isReady && <span className="absolute inset-x-2 top-0.5 h-1/2 rounded-xl bg-white/35 pointer-events-none" />}
                                        {isReady && <span className="tmb-shine absolute inset-y-0 -left-1/3 w-1/3 bg-white/40 pointer-events-none" />}
                                        <div className={`relative text-[12px] font-extrabold leading-tight ${w && !mine ? 'text-white/45' : ''}`}>{c.label}</div>
                                        {w ? (
                                            <div key={w.userId} className={`tmb-stamp relative mt-1 flex items-center justify-center gap-1 text-[11px] font-bold ${mine ? 'text-amber-200' : 'text-pink-100/65'}`}>
                                                {wp ? <Avatar p={wp} color={colorOf(w.userId)} size={16} /> : <Check size={11} />}
                                                <span className="truncate max-w-[70px]">{mine ? 'You!' : w.name}</span>
                                            </div>
                                        ) : busy ? (
                                            <div className="relative mt-1 flex justify-center"><span className="w-4 h-4 rounded-full border-2 border-amber-950/30 border-t-amber-950 animate-spin" /></div>
                                        ) : isReady ? (
                                            <div className="relative mt-0.5 text-[12px] font-black tracking-wider text-amber-950">CLAIM!</div>
                                        ) : (
                                            <div className="relative mt-0.5 text-[11px] font-bold flex items-center justify-center gap-1 text-amber-200/85">
                                                <span className="inline-flex items-center gap-0.5"><Coins size={10} /> {fmt(pot * c.pct)}</span>
                                                {needDab ? <span className="text-amber-300">· dab!</span> : oneAway ? <span className="tmb-glow text-pink-200">· 1 to go</span> : null}
                                            </div>
                                        )}
                                    </button>
                                );
                            })}
                        </div>
                    </section>
                )}

                {/* Round-over strip (when the end card is closed) */}
                {finished && endClosed && (
                    <motion.button initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} onClick={() => setEndHidden(null)}
                        className="rounded-2xl p-3 flex items-center gap-3 text-left bg-gradient-to-r from-amber-300/25 to-pink-500/10 border border-amber-300/40">
                        <span className="text-2xl tmb-float">🏆</span>
                        <span className="flex-1 min-w-0">
                            <span className="block font-display font-extrabold text-amber-100">{fullHouse?.userId === activeUser.id ? 'You won this round!' : 'Round over'}</span>
                            <span className="block text-xs text-pink-100/70">Tap to see winners</span>
                        </span>
                        <ChevronDown size={18} className="-rotate-90 text-amber-200" />
                    </motion.button>
                )}

                {/* ── My tickets ── */}
                {fresh && (
                    <section className="flex flex-col gap-3">
                        <div className="flex items-center gap-2">
                            <div className="text-[11px] font-black uppercase tracking-[0.2em] text-pink-100/80 flex items-center gap-1.5">
                                <TicketIcon size={13} /> My tickets <span className="text-pink-100/50">{tickets.length}/{MAX_TICKETS}</span>
                            </div>
                            {tickets.length > 0 && (
                                <button onClick={() => setAutoMark(a => !a)} role="switch" aria-checked={autoMark}
                                    className="ml-auto flex items-center gap-1.5 text-[11px] font-bold min-h-[36px]">
                                    <Wand2 size={13} className={autoMark ? 'text-emerald-300' : 'text-white/40'} />
                                    <span className={autoMark ? 'text-emerald-300' : 'text-white/55'}>Auto-dab</span>
                                    <span className={`relative w-9 h-5 rounded-full transition-colors ${autoMark ? 'bg-emerald-500' : 'bg-white/15'}`}>
                                        <span className={`absolute top-0.5 left-0 w-4 h-4 rounded-full bg-white shadow transition-transform ${autoMark ? 'translate-x-[18px]' : 'translate-x-0.5'}`} />
                                    </span>
                                </button>
                            )}
                        </div>

                        {tickets.length === 0 ? (
                            <div className="relative rounded-3xl p-5 text-center border-2 border-dashed border-pink-200/25 bg-white/[0.04]">
                                <div className="mx-auto w-40 rotate-[-4deg] tmb-float">
                                    <div className="rounded-t-xl overflow-hidden shadow-xl">
                                        <div className="h-5 bg-gradient-to-r from-rose-500 to-rose-700" />
                                        <div className="bg-[#fdf6e3] p-1.5 grid grid-cols-9 gap-[2px]">
                                            {Array.from({ length: 27 }, (_, i) => (
                                                <span key={i} className={`aspect-square rounded-[2px] ${[0, 3, 5, 7, 8, 10, 11, 13, 16, 17, 19, 21, 22, 24, 26].includes(i) ? 'bg-[#e7d9b4]' : 'bg-transparent'}`} />
                                            ))}
                                        </div>
                                    </div>
                                </div>
                                <h3 className="mt-4 font-display font-extrabold text-xl">{finished ? 'Round over' : 'Ready to play?'}</h3>
                                <p className="text-sm text-pink-100/70 mt-1">{finished ? 'Tickets open again when the next round starts.' : `Grab up to ${MAX_TICKETS} tickets for this round.`}</p>
                                {!finished && (
                                    <button onClick={buyTicket} disabled={!canBuy} className="btn-primary w-full mt-4" style={{ background: 'linear-gradient(135deg,#f472b6,#be185d)' }}>
                                        <TicketIcon size={18} /> {wallet < TICKET_PRICE ? 'Not enough coins' : <>Buy ticket · <Coins size={15} /> {TICKET_PRICE}</>}
                                    </button>
                                )}
                            </div>
                        ) : (
                            <>
                                {tickets.map((t, i) => (
                                    <motion.div key={t.ticketId || i} initial={{ opacity: 0, y: 24, rotate: -2, scale: 0.96 }} animate={{ opacity: 1, y: 0, rotate: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 20 }}>
                                        <Ticket ticketData={t} index={i} drawnNumbers={drawn} marks={ticketMarks[i]} onDab={dabHandlers[i]} autoMark={autoMark} current={current} previewNums={previewClaim ? new Set(cellsFor(previewClaim, t)) : null} />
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
                )}

                {/* ── 1–90 board ── */}
                {fresh && (
                    <section className="rounded-2xl bg-white/[0.06] border border-white/10 overflow-hidden">
                        <button onClick={() => setBoardOpen(o => !o)} className="w-full flex items-center gap-2 px-3 min-h-[44px]" aria-expanded={boardOpen}>
                            <span className="text-[11px] font-black uppercase tracking-[0.2em] text-pink-100/80">Number board</span>
                            <span className="text-[11px] font-bold text-pink-100/50 tabular-nums">{drawn.length} called · {90 - drawn.length} left</span>
                            <ChevronDown size={16} className={`ml-auto transition-transform ${boardOpen ? 'rotate-180' : ''}`} />
                        </button>
                        {boardOpen && (
                            <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
                                <NumberBoard drawnKey={drawn.join(',')} current={current} mine={myNums} />
                            </motion.div>
                        )}
                    </section>
                )}

                {/* ── Players ── */}
                {fresh && (
                    <section className="rounded-2xl p-3 bg-white/[0.06] border border-white/10">
                        <div className="flex items-center justify-between">
                            <div className="text-[11px] font-black uppercase tracking-[0.2em] text-pink-100/80 flex items-center gap-1.5"><Users size={13} /> Players <span className="text-pink-100/50">{players.length}</span></div>
                            <div className="flex items-center gap-1 rounded-full bg-amber-300/15 border border-amber-300/35 px-2.5 py-1 text-xs font-black text-amber-200">
                                <Trophy size={12} /> Pool <Coins size={12} /> <span className="tabular-nums">{fmt(gs.prizePool)}</span>
                            </div>
                        </div>
                        <div className="mt-2.5 flex flex-col gap-1.5 max-h-64 overflow-y-auto no-scrollbar">
                            {players.map(p => {
                                const wins = winsOf(p.id);
                                const me = p.id === activeUser.id;
                                return (
                                    <motion.div key={p.id} layout initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }}
                                        className={`flex items-center gap-2.5 rounded-xl px-2 py-1.5 ${me ? 'bg-pink-400/15 border border-pink-300/30' : 'bg-black/15 border border-transparent'}`}>
                                        <span className="relative shrink-0">
                                            <Avatar p={p} color={colorOf(p.id)} size={36} />
                                            {p.id === gs.hostId && <span className="absolute -top-1.5 -right-1 w-4 h-4 rounded-full grid place-items-center bg-amber-300 border border-amber-900/30"><Crown size={10} className="text-amber-900" /></span>}
                                        </span>
                                        <div className="flex-1 min-w-0 leading-tight">
                                            <div className="text-sm font-bold truncate">{me ? `${p.name} (You)` : p.name}</div>
                                            {wins.length > 0 ? (
                                                <div className="mt-0.5 flex flex-wrap gap-1">
                                                    {wins.map(c => <span key={c.id} className="rounded-full bg-amber-300/20 border border-amber-300/40 px-1.5 text-[11px] font-bold text-amber-200">{c.short}</span>)}
                                                </div>
                                            ) : <div className="text-[11px] text-pink-100/45">{p.id === gs.hostId ? 'Host' : 'Player'}</div>}
                                        </div>
                                        <div className="flex items-center gap-1 text-xs font-bold text-amber-200/90 tabular-nums"><Coins size={12} /> {fmt(me ? wallet : p.walletBalance)}</div>
                                    </motion.div>
                                );
                            })}
                        </div>
                        {players.length > 1 && !soloMode && <div className="mt-3 flex justify-center"><VoiceChat /></div>}
                    </section>
                )}

                {/* ── Chat + emojis (online only) ── */}
                {!soloMode && (
                <section className="rounded-2xl bg-white/[0.06] border border-white/10 overflow-hidden">
                    <div className="flex items-center gap-1 px-2 pt-2">
                        {EMOJIS.map(e => (
                            <button key={e} onClick={() => sendEmoji(e)} className="flex-1 h-11 rounded-xl text-xl grid place-items-center bg-white/[0.06] active:scale-90 transition-transform" aria-label={`Send ${e}`}>{e}</button>
                        ))}
                    </div>
                    <button onClick={() => { setChatOpen(o => !o); setUnread(0); }} className="w-full flex items-center gap-2 px-3 min-h-[44px]" aria-expanded={chatOpen}>
                        <MessageCircle size={15} className="text-pink-200 shrink-0" />
                        <span className="text-[11px] font-black uppercase tracking-[0.2em] text-pink-100/80 shrink-0">Room chat</span>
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
                                    const mine = m.senderId === activeUser.id;
                                    return (
                                        <div key={m.id} className={`max-w-[85%] rounded-2xl px-3 py-1.5 text-sm break-words ${mine ? 'self-end bg-pink-500/35 rounded-br-md' : 'self-start bg-white/10 rounded-bl-md'}`}>
                                            {!mine && <div className="text-[11px] font-bold text-pink-200/80">{m.senderName}</div>}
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
                )}
            </div>

            {/* ── End card ── */}
            <AnimatePresence>
                {showEnd && (
                    <motion.div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-[#12041a]/75 px-3 pb-[max(env(safe-area-inset-bottom),12px)]"
                        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                        <motion.div initial={{ y: 80, scale: 0.9, opacity: 0 }} animate={{ y: 0, scale: 1, opacity: 1 }} exit={{ y: 60, opacity: 0 }}
                            transition={{ type: 'spring', stiffness: 260, damping: 22, delay: 0.15 }}
                            className="w-full max-w-sm rounded-[28px] p-[2px] bg-gradient-to-b from-amber-200 via-pink-400 to-fuchsia-700 shadow-2xl">
                            <div className="rounded-[26px] bg-gradient-to-b from-[#5b1645] to-[#1d0722] px-4 pt-4 pb-4 text-white max-h-[82vh] overflow-y-auto no-scrollbar">
                                <div className="flex flex-col items-center text-center">
                                    {fullHouse ? (
                                        <div className="relative">
                                            <span className="tmb-float block">
                                                <Avatar p={playerOf(fullHouse.userId) || { name: fullHouse.name }} color={colorOf(fullHouse.userId)} size={72} />
                                            </span>
                                            <span className="absolute -top-4 left-1/2 -translate-x-1/2 text-2xl">👑</span>
                                        </div>
                                    ) : <span className="text-5xl tmb-float">🎱</span>}
                                    <div className="mt-2 text-[11px] font-black tracking-[0.3em] text-pink-200/80">ROUND OVER</div>
                                    <div className="font-display font-extrabold text-2xl leading-tight">
                                        {fullHouse ? (fullHouse.userId === activeUser.id ? 'You won! 🎉' : `${fullHouse.name} wins!`) : 'No Full House'}
                                    </div>
                                    <div className="text-xs text-pink-100/70">{fullHouse ? 'Full House' : 'All 90 numbers were called'}</div>
                                </div>

                                <div className="mt-3 flex flex-col gap-1.5">
                                    {CLAIMS.map(c => {
                                        const w = winners[c.id];
                                        const mine = w?.userId === activeUser.id;
                                        const wp = w && playerOf(w.userId);
                                        return (
                                            <div key={c.id} className={`flex items-center gap-2 rounded-xl px-2.5 py-1.5 ${mine ? 'bg-amber-300/20 border border-amber-300/50' : 'bg-white/[0.06] border border-white/10'}`}>
                                                <span className="w-[86px] shrink-0 text-[12px] font-extrabold">{c.label}</span>
                                                {w ? (
                                                    <span className="flex-1 min-w-0 flex items-center gap-1.5">
                                                        <Avatar p={wp || { name: w.name }} color={colorOf(w.userId)} size={20} />
                                                        <span className="truncate text-[12px] font-bold">{mine ? 'You' : w.name}</span>
                                                    </span>
                                                ) : <span className="flex-1 text-[12px] text-white/40">Unclaimed</span>}
                                                <span className={`flex items-center gap-0.5 text-[12px] font-black tabular-nums ${w ? 'text-amber-200' : 'text-white/30'}`}><Coins size={11} /> {fmt(pot * c.pct)}</span>
                                            </div>
                                        );
                                    })}
                                </div>

                                <div className="mt-3 grid grid-cols-2 gap-2">
                                    <div className="rounded-2xl bg-black/25 border border-white/10 px-3 py-2">
                                        <div className="text-[11px] font-bold uppercase tracking-wider text-pink-200/60">You won</div>
                                        <div className="font-display font-black text-xl text-amber-200 flex items-center gap-1"><Coins size={16} /> {fmt(myHaul)}</div>
                                    </div>
                                    <div className="rounded-2xl bg-black/25 border border-white/10 px-3 py-2">
                                        <div className="text-[11px] font-bold uppercase tracking-wider text-pink-200/60 flex items-center gap-1"><Flame size={11} /> Hunch</div>
                                        <div className="font-display font-black text-xl text-fuchsia-200">{hunchStats.right}/{hunchStats.total} <span className="text-[11px] font-bold text-pink-100/60">best {hunchBest}</span></div>
                                    </div>
                                </div>

                                <div className="mt-2.5 rounded-xl bg-white/[0.06] border border-white/10 px-3 py-2 text-center text-xs font-bold text-pink-100/85">
                                    {fullHouse?.userId === activeUser.id
                                        ? `Next goal: Beat your Hunch streak of ${hunchBest || 1} in the next round!`
                                        : tickets.length < MAX_TICKETS
                                            ? `Tip: Grab ${MAX_TICKETS} tickets next round to boost your claim odds!`
                                            : `So close! Beat ${fullHouse?.name || 'the winner'} to Full House next round!`}
                                </div>

                                <div className="mt-4 grid grid-cols-[1fr_1.4fr] gap-2">
                                    <button onClick={leaveRoom} className="flex items-center justify-center gap-2 rounded-2xl py-3.5 font-bold bg-white/10 border border-white/20 active:scale-[0.98] transition-transform">
                                        <HomeIcon size={18} /> Home
                                    </button>
                                    {isHost ? (
                                        <button onClick={restart} className="btn-primary" style={{ background: 'linear-gradient(135deg,#fbbf24,#d97706)', color: '#3a1d00' }}>
                                            <RotateCcw size={18} /> Play again
                                        </button>
                                    ) : (
                                        <button disabled className="btn-primary !opacity-70" style={{ background: 'linear-gradient(135deg,#a21caf,#701a75)' }}>
                                            <span className="w-4 h-4 rounded-full border-2 border-white/30 border-t-white animate-spin" /> Host restarts…
                                        </button>
                                    )}
                                </div>
                                <button onClick={() => setEndHidden(roundKey)} className="mt-2 w-full min-h-[40px] text-[12px] font-bold text-pink-100/60">View tickets</button>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}
