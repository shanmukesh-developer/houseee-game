import React, { useState, useContext, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppContext, backendUrl } from '../context/AppContext';
import { Trophy, Wallet, Users, Play, X, Coins, LogIn, WifiOff, Home as HomeIcon, User, Shuffle, Swords, ChevronRight } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { GameArtImg as GameArt } from '../components/GameArt';
import { gameByKey, AVATARS } from '../games';
import { playSound } from '../utils/audio';

import PortraitAvatar from '../components/Avatar';
import { LevelBadge } from '../components/RewardBurst';
import { loadPulse, levelInfo } from '../utils/rewards';
const newUserId = () => 'user_' + (crypto?.randomUUID?.().replace(/-/g, '').slice(0, 16) || Math.random().toString(36).slice(2, 14));

// Games whose screens are routed in App.jsx (new ones are added here when they ship).
const ROUTED = new Set(['houseee', 'ludo', 'snakesladders', 'tictactoe', 'sos', 'sweetmatch', 'bubbleshooter', 'blockblast', 'battleroyale', 'cararena', 'agargame', 'bombergrid', 'territorywar', 'coredefense', 'rummy', 'paddleduel', 'stardefender', 'tile2048', 'snake', 'bricksmash', 'blockdrop', 'dropball', 'laneracer', 'spaceraid', 'skyhopper', 'pixelrun', 'glowmaze', 'pinball', 'minesweep', 'sudoku', 'memoryflip', 'colorpour', 'ringsplash']);

const HERO = ['houseee', 'ludo', 'rummy', 'sweetmatch', 'bubbleshooter', 'snakesladders'];
const SHELVES = [
    { title: 'Party & Board', note: 'Play with friends', keys: ['houseee', 'ludo', 'snakesladders', 'tictactoe', 'sos'] },
    { title: 'Solo Puzzles', note: 'Play anytime, even offline', keys: ['colorpour', 'sweetmatch', 'bubbleshooter', 'blockblast', 'minesweep', 'sudoku', 'memoryflip'] },
    { title: 'Cards', note: 'Practice tables vs smart bots', keys: ['rummy'] },
    { title: 'Childhood Classics', note: 'The games from your first phone', keys: ['ringsplash', 'snake', 'dropball', 'spaceraid', 'laneracer', 'skyhopper', 'pixelrun'] },
    { title: 'Retro Arcade', note: 'Old-school arcade, offline', keys: ['glowmaze', 'pinball', 'blockdrop', 'bricksmash', 'stardefender', 'paddleduel', 'tile2048'] },
    { title: 'Arcade Arena', note: 'Fast real-time battles', keys: ['battleroyale', 'cararena', 'agargame', 'bombergrid', 'territorywar', 'coredefense'] },
];

function useConnection(socket) {
    const [connected, setConnected] = useState(socket.connected);
    useEffect(() => {
        const on = () => setConnected(true);
        const off = () => setConnected(false);
        socket.on('connect', on);
        socket.on('disconnect', off);
        socket.on('connect_error', off);
        return () => { socket.off('connect', on); socket.off('disconnect', off); socket.off('connect_error', off); };
    }, [socket]);
    return connected;
}

// shelves animate in only on the first visit; coming back from a game is instant
let firstVisit = true;

function GameCard({ g, onOpen, i }) {
    return (
        <motion.button
            initial={firstVisit ? { opacity: 0, y: 14 } : false} animate={{ opacity: 1, y: 0, transition: { delay: 0.04 * i } }}
            whileTap={{ scale: 0.96 }}
            onClick={() => onOpen(g)}
            className="relative shrink-0 w-[42vw] max-w-[180px] aspect-[3/4] rounded-[22px] overflow-hidden text-left border border-white/10 snap-start"
            style={{ boxShadow: `0 16px 30px -16px ${g.accent}` }}
        >
            <GameArt game={g} className="absolute inset-0 w-full h-full" />
            <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent" />
            <span className="absolute top-2 left-2 text-[10px] font-bold px-2 py-0.5 rounded-full bg-black/60 flex items-center gap-1">
                <Users size={10} /> {g.players}
            </span>
            {g.friends ? <span className="absolute top-2 right-2 text-[9px] font-black uppercase px-1.5 py-0.5 rounded-md bg-emerald-400 text-emerald-950">Online</span>
                : g.solo && <span className="absolute top-2 right-2 text-[9px] font-black uppercase px-1.5 py-0.5 rounded-md bg-white/90 text-slate-900">Solo</span>}
            <div className="absolute bottom-0 inset-x-0 p-3">
                <div className="font-display font-extrabold text-[17px] leading-tight drop-shadow">{g.title}</div>
                <div className="text-[11px] text-white/75 truncate">{g.subtitle}</div>
            </div>
        </motion.button>
    );
}

export default function Home() {
    useEffect(() => () => { firstVisit = false; }, []);
    const { user, setUser, socket, roomCode, gameType, setRoomCode, setGameType } = useContext(AppContext);
    // a Rummy table you were seated at (app closed / phone locked) — offer to jump back in
    const [rejoin, setRejoin] = useState(() => {
        try {
            const t = JSON.parse(localStorage.getItem('sv_rummy_table') || 'null');
            return t && t.code && Date.now() - t.at < 2 * 60 * 60 * 1000 ? t : null;
        } catch { return null; }
    });
    const [nameInput, setNameInput] = useState(user?.name || '');
    const [avatar, setAvatar] = useState(user?.avatar || AVATARS[0]);
    const [joinCode, setJoinCode] = useState('');
    const [sheetGame, setSheetGame] = useState(null);
    const [joinOpen, setJoinOpen] = useState(false);
    const [pulse, setPulse] = useState(loadPulse);
    useEffect(() => {
        const on = () => setPulse(loadPulse());
        window.addEventListener('sv:reward', on);
        return () => window.removeEventListener('sv:reward', on);
    }, []);
    const pulseInfo = levelInfo(pulse.xp);
    const sparkReady = pulse.lastSparkDay !== new Date().toISOString().slice(0, 10);
    const [profileFor, setProfileFor] = useState(null); // action waiting for a name
    const [pending, setPending] = useState(false);
    const [slide, setSlide] = useState(0);
    const connected = useConnection(socket);
    const navigate = useNavigate();
    const timer = useRef(null);

    useEffect(() => {
        if (roomCode && gameType) {
            setPending(false);
            const g = gameByKey(gameType);
            navigate(g ? g.route : '/room');
        }
    }, [roomCode, gameType, navigate]);

    useEffect(() => {
        const stop = () => setPending(false);
        socket.on('errorMsg', stop);
        return () => socket.off('errorMsg', stop);
    }, [socket]);

    // hero auto-advance
    useEffect(() => {
        timer.current = setInterval(() => setSlide(s => (s + 1) % HERO.length), 4500);
        return () => clearInterval(timer.current);
    }, []);
    const goSlide = (n) => { clearInterval(timer.current); setSlide((n + HERO.length) % HERO.length); };

    // run an action; if we don't know the player yet, ask first
    const withPlayer = (action) => {
        if (user) return action(user);
        setProfileFor(() => action);
    };
    // names are unique (first come, first served): check as the player types
    const [checked, setChecked] = useState({ name: '', state: 'idle', suggestions: [] });
    const wantedName = nameInput.replace(/\s+/g, ' ').trim();
    useEffect(() => {
        if (!profileFor || wantedName.length < 2) return;
        const ctrl = new AbortController();
        const t = setTimeout(async () => {
            try {
                const r = await fetch(`${backendUrl}/api/name-available?name=${encodeURIComponent(wantedName)}`, { signal: ctrl.signal });
                const j = await r.json();
                setChecked({ name: wantedName, state: j.available ? 'free' : 'taken', suggestions: j.suggestions || [] });
            } catch { if (!ctrl.signal.aborted) setChecked({ name: wantedName, state: 'offline', suggestions: [] }); }
        }, 350);
        return () => { clearTimeout(t); ctrl.abort(); };
    }, [wantedName, profileFor]);
    const nameCheck = wantedName.length < 2 ? { state: 'idle', suggestions: [] } : checked.name === wantedName ? checked : { state: 'checking', suggestions: [] };

    const saveProfile = () => {
        const name = nameInput.replace(/\s+/g, ' ').trim();
        if (!name || nameCheck.state === 'taken') return;
        const created = { id: newUserId(), name: name.slice(0, 24), avatar, walletBalance: 0, role: 'player' };
        setUser(created);
        playSound('join');
        const next = profileFor;
        setProfileFor(null);
        if (next) setTimeout(() => next(created), 50);
    };

    const host = (key, asRoom = false) => withPlayer((me) => {
        const g = gameByKey(key);
        setSheetGame(null);
        if (g?.solo && !asRoom) { navigate(g.route); return; }
        setPending(true);
        socket.emit('createRoom', { userId: me.id, userFallback: me, gameType: key });
    });

    const join = (e) => {
        e?.preventDefault();
        const code = joinCode.trim().toUpperCase();
        if (code.length !== 5) return;
        withPlayer((me) => {
            setPending(true);
            setJoinOpen(false);
            socket.emit('joinRoom', { userId: me.id, roomCode: code, userFallback: me });
        });
    };

    const quickSolo = () => {
        const solos = ['sweetmatch', 'bubbleshooter', 'blockblast', 'snake', 'blockdrop', 'bricksmash', 'stardefender', 'tile2048', 'dropball', 'laneracer', 'spaceraid', 'skyhopper', 'pixelrun', 'glowmaze', 'pinball', 'minesweep', 'sudoku', 'memoryflip', 'colorpour', 'ringsplash'].filter(k => ROUTED.has(k));
        host(solos[Math.floor(Math.random() * solos.length)]);
    };

    const hero = gameByKey(HERO[slide]);

    return (
        <div className="min-h-screen pb-32 text-white">
            <div className="pointer-events-none fixed inset-0 -z-10 hub-backdrop" />

            {/* Top bar: player identity like a game profile */}
            <header className="sticky top-0 z-30 px-4 pt-[max(env(safe-area-inset-top),12px)] pb-3 bg-[#070b18]/[0.97]">
                <div className="max-w-3xl mx-auto flex items-center gap-3">
                    <button onClick={() => (user ? navigate('/profile') : setProfileFor(() => () => {}))} className="flex items-center gap-2.5 min-w-0">
                        <span className="relative w-11 h-11 shrink-0 rounded-2xl grid place-items-center text-2xl bg-gradient-to-br from-violet-500 to-sky-500 p-[2px]">
                            <span className="w-full h-full rounded-[14px] bg-[#0b1029] grid place-items-center overflow-hidden">{user ? <PortraitAvatar id={user.avatar} size={38} /> : '🎮'}</span>
                            <span className="absolute -right-2 -bottom-2"><LevelBadge level={pulseInfo.level} tier={pulseInfo.tier} size={22} /></span>
                        </span>
                        <span className="text-left min-w-0">
                            <span className="block font-display font-extrabold text-base leading-tight truncate max-w-[150px]">{user ? user.name : 'Guest player'}</span>
                            <span className="flex items-center gap-1.5 mt-0.5">
                                <span className="text-[10px] font-black uppercase tracking-[0.14em]" style={{ color: pulseInfo.tier.from }}>{pulseInfo.tier.name}</span>
                                <span className="relative w-16 h-1.5 rounded-full bg-white/10 overflow-hidden"><span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.max(4, pulseInfo.pct * 100)}%`, background: `linear-gradient(90deg,${pulseInfo.tier.from},${pulseInfo.tier.to})` }} /></span>
                                {sparkReady && <span className="text-[10px] font-black text-yellow-300 sv-spark" title="First game today gives bonus XP">⚡</span>}
                            </span>
                        </span>
                    </button>
                    <div className="ml-auto flex items-center gap-2">
                        {!connected && <span className="text-amber-300 animate-pulse" title="Connecting to game server"><WifiOff size={18} /></span>}
                        <button onClick={() => user && navigate('/ledger')} className="flex items-center gap-1.5 pl-1.5 pr-3 py-1 rounded-full bg-gradient-to-b from-amber-300/20 to-amber-500/10 border border-amber-300/40">
                            <span className="w-6 h-6 rounded-full grid place-items-center bg-gradient-to-br from-yellow-200 to-amber-500 shadow-inner"><Coins size={13} className="text-amber-900" /></span>
                            <span className="font-black text-amber-200">{Math.floor(Number(user?.walletBalance || 0)).toLocaleString('en-IN')}</span>
                        </button>
                    </div>
                </div>
            </header>

            <main className="max-w-3xl mx-auto space-y-6">
                {rejoin && user && !roomCode && (
                    <div className="mx-4 flex items-center gap-3 rounded-2xl border border-emerald-300/40 bg-gradient-to-r from-emerald-500/20 to-emerald-400/5 px-4 py-3">
                        <span className="text-2xl">🃏</span>
                        <div className="flex-1 min-w-0">
                            <div className="text-[14px] font-black">Your Rummy table is waiting</div>
                            <div className="text-[12px] text-emerald-100/75">Room {rejoin.code} · tap to jump back in</div>
                        </div>
                        <button onClick={() => { setRoomCode(rejoin.code); setGameType('rummy'); setRejoin(null); }} className="h-11 px-4 rounded-xl font-black text-emerald-950 bg-gradient-to-b from-emerald-200 to-emerald-400">Rejoin</button>
                        <button onClick={() => { try { localStorage.removeItem('sv_rummy_table'); } catch { /* ignore */ } setRejoin(null); }} aria-label="Dismiss" className="w-9 h-9 rounded-lg grid place-items-center text-white/60">✕</button>
                    </div>
                )}
                {!connected && (
                    <div className="mx-4 rounded-2xl border border-amber-400/30 bg-amber-400/10 text-amber-200 text-xs px-4 py-2.5">
                        Waking the game server… multiplayer is ready in under a minute. Solo games work right now.
                    </div>
                )}

                {/* Hero carousel */}
                <section className="px-4">
                    <div className="relative rounded-[28px] overflow-hidden aspect-[16/11] border border-white/10 shadow-[0_24px_50px_-20px_rgba(0,0,0,0.9)]">
                        <AnimatePresence initial={false}>
                            <motion.div key={hero.key} className="absolute inset-0"
                                initial={{ opacity: 0, scale: 1.06 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}
                                transition={{ duration: 0.6 }}
                                drag="x" dragConstraints={{ left: 0, right: 0 }} dragElastic={0.2}
                                onDragEnd={(_, info) => { if (info.offset.x < -40) goSlide(slide + 1); else if (info.offset.x > 40) goSlide(slide - 1); }}
                            >
                                <GameArt game={hero} className="absolute inset-0 w-full h-full" />
                                <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/25 to-transparent" />
                                <div className="absolute bottom-0 inset-x-0 p-5">
                                    <span className="text-[10px] font-black uppercase tracking-[0.25em] px-2 py-1 rounded-md" style={{ background: hero.accent, color: '#0b1029' }}>
                                        {hero.solo ? 'Solo' : 'Multiplayer'}
                                    </span>
                                    <h1 className="mt-2 text-4xl font-black leading-none drop-shadow-lg">{hero.title}</h1>
                                    <p className="text-sm text-white/80 mt-1">{hero.subtitle} · {hero.players === '1' ? 'Solo' : `${hero.players} players`}</p>
                                </div>
                                <button disabled={pending} onClick={() => host(hero.key)}
                                    className="absolute right-4 bottom-5 w-16 h-16 rounded-full grid place-items-center text-slate-900 font-black shadow-[0_10px_25px_-6px_rgba(0,0,0,0.8)] disabled:opacity-60"
                                    style={{ background: `radial-gradient(circle at 35% 30%, #fff, ${hero.accent} 60%)` }}
                                    aria-label={`Play ${hero.title}`}>
                                    <Play size={26} fill="currentColor" className="ml-1" />
                                </button>
                            </motion.div>
                        </AnimatePresence>
                        <div className="absolute top-3 right-3 flex gap-1.5">
                            {HERO.map((k, i) => (
                                <button key={k} onClick={() => goSlide(i)} data-fx="off" aria-label={`Show ${k}`}
                                    className={`h-1.5 rounded-full transition-all ${i === slide ? 'w-6 bg-white' : 'w-1.5 bg-white/45'}`} />
                            ))}
                        </div>
                    </div>
                </section>

                {/* Quick actions */}
                <section className="px-4 grid grid-cols-3 gap-2.5">
                    {[
                        { label: 'Play with friends', icon: Swords, grad: 'from-emerald-400 to-teal-600', on: () => setSheetGame(gameByKey('ludo')) },
                        { label: 'Join a room', icon: LogIn, grad: 'from-sky-400 to-indigo-600', on: () => setJoinOpen(true) },
                        { label: 'Quick solo', icon: Shuffle, grad: 'from-fuchsia-400 to-pink-600', on: quickSolo },
                    ].map(a => (
                        <button key={a.label} onClick={a.on} className={`relative rounded-2xl p-3 pt-4 text-left bg-gradient-to-br ${a.grad} overflow-hidden shadow-[0_12px_24px_-14px_rgba(0,0,0,0.9)]`}>
                            <span className="absolute -right-3 -top-3 w-14 h-14 rounded-full bg-white/15" />
                            <a.icon size={22} className="relative" />
                            <span className="relative block mt-2 text-[13px] font-extrabold leading-tight">{a.label}</span>
                        </button>
                    ))}
                </section>

                {/* Shelves */}
                {SHELVES.filter(shelf => shelf.keys.some(k => ROUTED.has(k))).map(shelf => (
                    <section key={shelf.title}>
                        <div className="px-4 flex items-end justify-between mb-2.5">
                            <div>
                                <h2 className="text-xl font-extrabold leading-tight">{shelf.title}</h2>
                                <p className="text-xs text-slate-400">{shelf.note}</p>
                            </div>
                            <ChevronRight size={18} className="text-slate-500" />
                        </div>
                        <div className="flex gap-3 overflow-x-auto no-scrollbar px-4 pb-2 snap-x snap-mandatory">
                            {shelf.keys.filter(k => ROUTED.has(k)).map((k, i) => gameByKey(k) && <GameCard key={k} g={gameByKey(k)} i={i} onOpen={setSheetGame} />)}
                        </div>
                    </section>
                ))}
            </main>

            {/* Bottom nav */}
            <nav className="fixed bottom-0 inset-x-0 z-30 pb-[max(env(safe-area-inset-bottom),10px)] pt-2 px-4 bg-gradient-to-t from-[#070b18] via-[#070b18]/95 to-transparent">
                <div className="max-w-md mx-auto grid grid-cols-4 gap-1 p-1.5 rounded-[22px] bg-slate-900/[0.97] border border-white/10">
                    <button className="dock-btn text-white bg-white/10"><HomeIcon size={20} /><span>Home</span></button>
                    <button onClick={() => navigate('/leaderboard')} className="dock-btn text-amber-300"><Trophy size={20} /><span>Leaders</span></button>
                    <button onClick={() => withPlayer(() => navigate('/ledger'))} className="dock-btn text-sky-300"><Wallet size={20} /><span>Wallet</span></button>
                    <button onClick={() => withPlayer(() => navigate('/profile'))} className="dock-btn text-violet-300"><User size={20} /><span>Profile</span></button>
                </div>
            </nav>

            {/* Game sheet */}
            <AnimatePresence>
                {sheetGame && (
                    <motion.div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                        <div className="absolute inset-0 bg-black/70" onClick={() => setSheetGame(null)} />
                        <motion.div
                            initial={{ y: 60, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 60, opacity: 0 }}
                            transition={{ type: 'spring', damping: 26, stiffness: 300 }}
                            className="relative w-full sm:max-w-md rounded-t-[28px] sm:rounded-[28px] overflow-hidden bg-slate-950 border border-white/10 pb-[env(safe-area-inset-bottom)]"
                        >
                            <div className="relative h-52">
                                <GameArt game={sheetGame} className="absolute inset-0 w-full h-full" />
                                <div className="absolute inset-0 bg-gradient-to-t from-slate-950 to-transparent" />
                                <button onClick={() => setSheetGame(null)} className="absolute top-3 right-3 p-2 rounded-full bg-black/50" aria-label="Close"><X size={18} /></button>
                            </div>
                            <div className="px-5 pb-5 -mt-8 relative">
                                <h3 className="text-3xl font-black">{sheetGame.title}</h3>
                                <p className="text-sm mt-1 font-semibold" style={{ color: sheetGame.accent }}>{sheetGame.subtitle} · {sheetGame.players === '1' ? 'Solo' : `${sheetGame.players} players`}</p>
                                <p className="text-slate-300 text-sm mt-3 leading-relaxed">{sheetGame.howTo}</p>
                                <button disabled={pending} onClick={() => host(sheetGame.key)} className="mt-5 w-full btn-primary text-lg"
                                    style={{ background: `linear-gradient(135deg, ${sheetGame.accent}, ${sheetGame.to})` }}>
                                    <Play size={20} fill="currentColor" /> {sheetGame.solo ? 'Play now' : pending ? 'Opening room…' : 'Create room'}
                                </button>
                                {sheetGame.friends && (
                                    <button disabled={pending} onClick={() => host(sheetGame.key, true)} className="mt-2 w-full py-3 rounded-2xl font-black text-white bg-white/10 border border-white/20">
                                        👥 {pending ? 'Opening room…' : 'Play with friends — create room'}
                                    </button>
                                )}
                                {(!sheetGame.solo || sheetGame.friends) && (
                                    <button onClick={() => { setSheetGame(null); setJoinOpen(true); }} className="mt-2 w-full py-3 rounded-2xl bg-white/5 border border-white/10 font-bold text-slate-200">
                                        Join a friend's room
                                    </button>
                                )}
                                {sheetGame.pass && (
                                    <div className="mt-3 rounded-2xl bg-white/[0.04] border border-white/10 p-3">
                                        <div className="text-xs font-bold text-slate-300 mb-2">📱 Pass &amp; Play — friends on this phone, offline</div>
                                        <div className="flex gap-2">
                                            {[2, 3, 4].filter(n => n <= sheetGame.pass).map(n => (
                                                <button key={n} onClick={() => { setSheetGame(null); navigate(`${sheetGame.route}?mode=pass&players=${n}`); }}
                                                    className="flex-1 py-2.5 rounded-xl font-bold text-sm bg-gradient-to-b from-slate-700 to-slate-800 border border-white/10">
                                                    {n} players
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}
                                {sheetGame.cpu && (
                                    <div className="mt-3 rounded-2xl bg-white/[0.04] border border-white/10 p-3">
                                        <div className="text-xs font-bold text-slate-300 mb-2">🤖 Play vs Computer — works offline</div>
                                        <div className="flex gap-2">
                                            {Array.from({ length: sheetGame.cpu }, (_, i) => i + 1).map(n => (
                                                <button key={n} onClick={() => { setSheetGame(null); navigate(`${sheetGame.route}?mode=cpu&bots=${n}`); }}
                                                    className="flex-1 py-2.5 rounded-xl font-bold text-sm bg-gradient-to-b from-slate-700 to-slate-800 border border-white/10">
                                                    {sheetGame.cpu === 1 ? 'Play now' : `vs ${n} bot${n > 1 ? 's' : ''}`}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Join modal */}
            <AnimatePresence>
                {joinOpen && (
                    <motion.div className="fixed inset-0 z-50 grid place-items-center px-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                        <div className="absolute inset-0 bg-black/70" onClick={() => setJoinOpen(false)} />
                        <motion.form onSubmit={join} initial={{ scale: 0.9 }} animate={{ scale: 1 }} className="relative w-full max-w-sm rounded-3xl p-6 bg-slate-900 border border-white/10 text-center">
                            <LogIn size={32} className="mx-auto text-sky-300" />
                            <h3 className="mt-2 text-2xl font-black">Join a room</h3>
                            <p className="text-sm text-slate-400">Type the 5-letter code your friend shared.</p>
                            <input autoFocus value={joinCode} maxLength={5}
                                onChange={(e) => setJoinCode(e.target.value.replace(/[^a-z0-9]/gi, '').toUpperCase())}
                                placeholder="ABCDE"
                                className="mt-4 w-full bg-slate-950 border-2 border-slate-700 focus:border-sky-400 rounded-2xl py-4 text-center font-mono text-3xl tracking-[0.4em] outline-none uppercase" />
                            <button type="submit" disabled={joinCode.length !== 5 || pending} className="mt-4 w-full btn-primary" style={{ background: 'linear-gradient(135deg,#38bdf8,#4f46e5)' }}>
                                {pending ? 'Joining…' : 'Join'}
                            </button>
                        </motion.form>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* First-time player setup */}
            <AnimatePresence>
                {profileFor !== null && (
                    <motion.div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                        <div className="absolute inset-0 bg-black/75" onClick={() => setProfileFor(null)} />
                        <motion.div initial={{ y: 60 }} animate={{ y: 0 }} className="relative w-full sm:max-w-md rounded-t-[28px] sm:rounded-[28px] p-6 bg-slate-950 border border-white/10 pb-[max(env(safe-area-inset-bottom),24px)]">
                            <h3 className="text-2xl font-black">Create your player</h3>
                            <p className="text-sm text-slate-400">Friends see this in every game.</p>
                            <div className="mt-4 grid grid-cols-4 gap-2.5 max-h-[40vh] overflow-y-auto no-scrollbar p-1">
                                {AVATARS.map(a => (
                                    <button key={a} onClick={() => setAvatar(a)}
                                        className={`aspect-square rounded-2xl grid place-items-center transition-all ${avatar === a ? 'bg-violet-500/30 border-2 border-violet-400 scale-110' : 'bg-slate-800 border border-slate-700'}`}><PortraitAvatar id={a} size={40} /></button>
                                ))}
                            </div>
                            <input autoFocus value={nameInput} onChange={(e) => setNameInput(e.target.value)} maxLength={24} placeholder="Your name"
                                onKeyDown={(e) => e.key === 'Enter' && saveProfile()}
                                className={`mt-4 w-full bg-slate-900 border rounded-2xl px-4 py-3.5 text-white placeholder-slate-500 outline-none ${nameCheck.state === 'taken' ? 'border-rose-400' : nameCheck.state === 'free' ? 'border-emerald-400' : 'border-slate-700 focus:border-violet-400'}`} />
                            <div className="mt-2 min-h-[20px] text-xs font-semibold">
                                {nameCheck.state === 'checking' && <span className="text-slate-400">Checking name…</span>}
                                {nameCheck.state === 'free' && <span className="text-emerald-300">✓ This name is yours to take</span>}
                                {nameCheck.state === 'offline' && <span className="text-slate-400">Offline — we'll check the name when you connect</span>}
                                {nameCheck.state === 'taken' && (
                                    <div>
                                        <span className="text-rose-300">Someone already has this name. Try:</span>
                                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                                            {nameCheck.suggestions.map(sg => (
                                                <button key={sg} onClick={() => setNameInput(sg)} className="px-2.5 py-1 rounded-full bg-violet-500/20 border border-violet-400/40 text-violet-100">{sg}</button>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                            <button onClick={saveProfile} disabled={!nameInput.trim() || nameCheck.state === 'taken'} className="mt-3 w-full btn-primary disabled:opacity-50" style={{ background: 'linear-gradient(135deg,#a855f7,#6366f1)' }}>
                                Let's play
                            </button>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}
