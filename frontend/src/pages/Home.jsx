import React, { useState, useContext, useEffect, useRef, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppContext, backendUrl } from '../context/AppContext';
import {
    Trophy, Wallet, Users, Play, X, Coins, LogIn, WifiOff, Home as HomeIcon,
    User, Shuffle, Swords, ChevronRight, Search, Volume2, VolumeX, Flame, Sparkles, Heart, Crown, Info
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { GameArtImg as GameArt } from '../components/GameArt';
import AmbientBackdrop from '../components/AmbientBackdrop';
import { readActiveRoom, forgetActiveRoom } from '../utils/activeRoom';
import { GAMES, gameByKey, AVATARS } from '../games';
import { playSound, fxSettings } from '../utils/audio';

import PortraitAvatar from '../components/Avatar';
import { LevelBadge } from '../components/RewardBurst';
import { loadPulse, levelInfo, TIERS } from '../utils/rewards';
const newUserId = () => 'user_' + (crypto?.randomUUID?.().replace(/-/g, '').slice(0, 16) || Math.random().toString(36).slice(2, 14));
const RECENT_KEY = 'sv_recent_games';
const FAV_KEY = 'sv_fav_games';

// Games whose screens are routed in App.jsx (new ones are added here when they ship).
const ROUTED = new Set(['houseee', 'truthdare', 'moodu', 'ludo', 'snakesladders', 'tictactoe', 'sos', 'sweetmatch', 'bubbleshooter', 'blockblast', 'battleroyale', 'cararena', 'agargame', 'bombergrid', 'territorywar', 'coredefense', 'rummy', 'paddleduel', 'stardefender', 'tile2048', 'snake', 'bricksmash', 'blockdrop', 'dropball', 'laneracer', 'spaceraid', 'skyhopper', 'pixelrun', 'glowmaze', 'pinball', 'minesweep', 'sudoku', 'memoryflip', 'colorpour', 'ringsplash']);

const HERO = ['houseee', 'ludo', 'rummy', 'battleroyale', 'sweetmatch', 'cararena'];
const SHELVES = [
    { title: 'Party & Board', note: 'Play with friends', keys: ['houseee', 'truthdare', 'ludo', 'snakesladders', 'tictactoe', 'sos'] },
    { title: 'Solo Puzzles', note: 'Play anytime, even offline', keys: ['colorpour', 'sweetmatch', 'bubbleshooter', 'blockblast', 'minesweep', 'sudoku', 'memoryflip'] },
    { title: 'Cards', note: 'Practice tables vs smart bots', keys: ['rummy', 'moodu'] },
    { title: 'Childhood Classics', note: 'The games from your first phone', keys: ['ringsplash', 'snake', 'dropball', 'spaceraid', 'laneracer', 'skyhopper', 'pixelrun'] },
    { title: 'Retro Arcade', note: 'Old-school arcade, offline', keys: ['glowmaze', 'pinball', 'blockdrop', 'bricksmash', 'stardefender', 'paddleduel', 'tile2048'] },
    { title: 'Arcade Arena', note: 'Fast real-time battles', keys: ['battleroyale', 'cararena', 'agargame', 'bombergrid', 'territorywar', 'coredefense'] },
];

const FILTER_TABS = [
    { key: 'all', label: 'All' },
    { key: 'favs', label: 'Favorites' },
    { key: 'party', label: 'Party' },
    { key: 'board', label: 'Board' },
    { key: 'cards', label: 'Cards' },
    { key: 'arena', label: 'Arena' },
    { key: 'solo', label: 'Solo' },
    { key: 'retro', label: 'Retro' },
    { key: 'childhood', label: 'Classics' },
];

function loadFavGames() {
    try {
        const list = JSON.parse(localStorage.getItem(FAV_KEY) || '[]');
        return Array.isArray(list) ? list.filter(k => ROUTED.has(k)) : [];
    } catch {
        return [];
    }
}

function toggleFavGame(key) {
    try {
        const cur = loadFavGames();
        const next = cur.includes(key) ? cur.filter(k => k !== key) : [key, ...cur];
        localStorage.setItem(FAV_KEY, JSON.stringify(next));
        return next;
    } catch {
        return [];
    }
}

function loadRecentGames() {
    try {
        const list = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
        return Array.isArray(list) ? list.filter(k => ROUTED.has(k)) : [];
    } catch {
        return [];
    }
}

function recordRecentGame(key) {
    try {
        const next = [key, ...loadRecentGames().filter(k => k !== key)].slice(0, 6);
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
        return next;
    } catch {
        return [];
    }
}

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

const BEST_READERS = {
    blockblast: () => { const v = +localStorage.getItem('blockblast_highscore') || 0; return v > 0 ? `Best ${v.toLocaleString('en-IN')}` : null; },
    bubbleshooter: () => { const v = +localStorage.getItem('sv_bubble_best') || 0; return v > 0 ? `Best ${v.toLocaleString('en-IN')}` : null; },
    sweetmatch: () => { try { const p = JSON.parse(localStorage.getItem('sv_sweet_progress') || 'null'); const s = Object.values(p?.stars || {}).reduce((a, b) => a + b, 0); return p?.unlocked > 1 ? `Level ${p.unlocked} · ${s}★` : null; } catch { return null; } },
    snake: () => { const v = +localStorage.getItem('sv_snake_best') || 0; return v > 0 ? `Best ${v.toLocaleString('en-IN')}` : null; },
    bricksmash: () => { const v = +localStorage.getItem('sv_brick_best') || 0; return v > 0 ? `Best ${v.toLocaleString('en-IN')}` : null; },
    blockdrop: () => { const v = +localStorage.getItem('sv_blockdrop_best') || 0; return v > 0 ? `Best ${v.toLocaleString('en-IN')}` : null; },
    glowmaze: () => { const v = +localStorage.getItem('sv_glowmaze_best') || 0; return v > 0 ? `Best ${v.toLocaleString('en-IN')}` : null; },
    pinball: () => { const v = +localStorage.getItem('sv_pinball_best') || 0; return v > 0 ? `Best ${v.toLocaleString('en-IN')}` : null; },
    skyhopper: () => { const v = +localStorage.getItem('sv_sky_best') || 0; return v > 0 ? `Best ${v}` : null; },
    pixelrun: () => { try { const p = JSON.parse(localStorage.getItem('sv_pixelrun_prog') || 'null'); return p?.unlocked > 1 ? `Stage ${p.unlocked}` : null; } catch { return null; } },
    tile2048: () => { const v = +localStorage.getItem('sv_2048_best') || 0; return v > 0 ? `Best ${v.toLocaleString('en-IN')}` : null; },
    dropball: () => { const v = +localStorage.getItem('sv_dropball_best') || 0; return v > 0 ? `Best ${v.toLocaleString('en-IN')}` : null; },
    laneracer: () => { const v = +localStorage.getItem('sv_laneracer_best') || 0; return v > 0 ? `Best ${v.toLocaleString('en-IN')}` : null; },
    spaceraid: () => { const v = +localStorage.getItem('sv_spaceraid_best') || 0; return v > 0 ? `Best ${v.toLocaleString('en-IN')}` : null; },
    colorpour: () => { const v = +localStorage.getItem('sv_colorpour_lv') || 0; return v > 1 ? `Level ${v}` : null; },
    ringsplash: () => { const v = +localStorage.getItem('sv_ringsplash_lv') || 0; return v > 1 ? `Level ${v}` : null; },
    memoryflip: () => { const v = +localStorage.getItem('sv_mem_lv') || 0; return v > 1 ? `Level ${v}` : null; },
    ludo: () => { try { const r = JSON.parse(localStorage.getItem('sv_ludo_record') || 'null'); return r?.wins ? `${r.wins} win${r.wins > 1 ? 's' : ''}` : null; } catch { return null; } },
};
function bestFor(key) { try { return BEST_READERS[key]?.() || null; } catch { return null; } }

function GameCard({ g, onOpen, i, grid = false, isFav = false }) {
    return (
        <motion.button
            initial={firstVisit ? { opacity: 0, y: 14 } : false}
            animate={{ opacity: 1, y: 0, transition: { delay: Math.min(0.32, 0.035 * i) } }}
            whileHover={{ y: -3 }}
            whileTap={{ scale: 0.96 }}
            onClick={() => { playSound('tap', { shakeScreen: false }); onOpen(g); }}
            className={`group relative overflow-hidden text-left border border-white/15 rounded-[22px] ${grid ? 'w-full aspect-[3/4]' : 'shrink-0 w-[42vw] max-w-[180px] aspect-[3/4] snap-start'}`}
            style={{ boxShadow: `0 16px 32px -14px ${g.accent}, inset 0 1px 0 rgba(255,255,255,0.22)` }}
        >
            <GameArt game={g} className="absolute inset-0 w-full h-full transition-transform duration-500 group-hover:scale-105" />
            <div className="sv-card-sheen pointer-events-none" />
            <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/25 to-transparent" />
            <span className="absolute top-2 left-2 text-[10px] font-bold px-2 py-0.5 rounded-full bg-black/65 border border-white/10 flex items-center gap-1">
                <Users size={10} /> {g.players}
            </span>
            {isFav && (
                <span className="absolute top-8 left-2 w-5 h-5 rounded-full bg-rose-500/90 border border-rose-200/70 grid place-items-center shadow" aria-label="Favorited">
                    <Heart size={10} className="fill-white text-white" />
                </span>
            )}
            {g.featured ? (
                <span className="absolute top-2 right-2 text-[9px] font-black uppercase px-1.5 py-0.5 rounded-md bg-gradient-to-r from-amber-300 to-orange-400 text-amber-950 shadow">Hot</span>
            ) : g.friends ? (
                <span className="absolute top-2 right-2 text-[9px] font-black uppercase px-1.5 py-0.5 rounded-md bg-emerald-400 text-emerald-950">Online</span>
            ) : g.solo && (
                <span className="absolute top-2 right-2 text-[9px] font-black uppercase px-1.5 py-0.5 rounded-md bg-white/90 text-slate-900">Solo</span>
            )}
            <div className="absolute bottom-0 inset-x-0 p-3">
                <div className="font-display font-extrabold text-[17px] leading-tight drop-shadow">{g.title}</div>
                <div className="text-[11px] text-white/75 truncate">{g.subtitle}</div>
            </div>
        </motion.button>
    );
}

export default function Home() {
    useEffect(() => () => { firstVisit = false; }, []);
    const { user, setUser, socket, roomCode, gameType } = useContext(AppContext);
    // a room you were seated in (app closed / phone locked) — offer to jump back in
    const [rejoin, setRejoin] = useState(readActiveRoom);
    const [nameInput, setNameInput] = useState(user?.name || '');
    const [avatar, setAvatar] = useState(user?.avatar || AVATARS[0]);
    const [joinCode, setJoinCode] = useState('');
    const [sheetGame, setSheetGame] = useState(null);
    const [joinOpen, setJoinOpen] = useState(false);
    const [friendsOpen, setFriendsOpen] = useState(false);
    const [pulseOpen, setPulseOpen] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const [activeCategory, setActiveCategory] = useState('all');
    const [recentKeys, setRecentKeys] = useState(loadRecentGames);
    const [favKeys, setFavKeys] = useState(loadFavGames);
    const [soundOn, setSoundOn] = useState(() => fxSettings.sound);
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

    if (pending && roomCode && gameType) setPending(false);
    useEffect(() => {
        if (roomCode && gameType) {
            const g = gameByKey(gameType);
            navigate(g ? g.route : '/room');
        }
    }, [roomCode, gameType, navigate]);

    useEffect(() => {
        const stop = () => setPending(false);
        socket.on('errorMsg', stop);
        return () => socket.off('errorMsg', stop);
    }, [socket]);

    // hero auto-advance (pauses while any modal is open)
    const modalOpen = Boolean(sheetGame || joinOpen || friendsOpen || pulseOpen || profileFor !== null);
    useEffect(() => {
        if (modalOpen) return undefined;
        timer.current = setInterval(() => setSlide(s => (s + 1) % HERO.length), 4500);
        return () => clearInterval(timer.current);
    }, [modalOpen]);
    const goSlide = (n) => { clearInterval(timer.current); setSlide((n + HERO.length) % HERO.length); };

    const toggleSound = () => {
        const next = !soundOn;
        fxSettings.set('sound', next);
        setSoundOn(next);
        if (next) playSound('tap', { shakeScreen: false });
    };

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
        setRecentKeys(recordRecentGame(key));
        setSheetGame(null);
        if (g?.solo && !asRoom) { navigate(g.route); return; }
        setPending(true);
        socket.emit('createRoom', { userId: me.id, userFallback: me, gameType: key });
    });

    const launchOfflineGame = (route, key) => {
        if (key) setRecentKeys(recordRecentGame(key));
        setSheetGame(null);
        navigate(route);
    };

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

    const isFiltering = activeCategory !== 'all' || searchQuery.trim().length > 0;
    const filteredGames = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return GAMES.filter(g => ROUTED.has(g.key)).filter(g => {
            const catMatch = activeCategory === 'all'
                ? true
                : activeCategory === 'favs'
                    ? favKeys.includes(g.key)
                    : g.category === activeCategory;
            if (!catMatch) return false;
            if (!q) return true;
            return g.title.toLowerCase().includes(q) || g.subtitle.toLowerCase().includes(q) || g.category.toLowerCase().includes(q);
        });
    }, [activeCategory, searchQuery, favKeys]);

    const hero = gameByKey(HERO[slide]);

    return (
        <div className="min-h-screen pb-32 text-white">
            <AmbientBackdrop />

            {/* Top bar: player identity like a game profile */}
            <header className="sticky top-0 z-30 px-4 pt-[max(env(safe-area-inset-top),12px)] pb-3 bg-[#070b18]/92 border-b border-white/[0.06]">
                <div className="max-w-3xl mx-auto flex items-center gap-2.5">
                    <button onClick={() => (user ? navigate('/profile') : setProfileFor(() => () => {}))} className="flex items-center gap-2.5 min-w-0">
                        <span className="relative w-11 h-11 shrink-0 rounded-2xl grid place-items-center text-2xl bg-gradient-to-br from-violet-500 to-sky-500 p-[2px] shadow-[0_0_20px_rgba(139,92,246,0.35)]">
                            <span className="w-full h-full rounded-[14px] bg-[#0b1029] grid place-items-center overflow-hidden">{user ? <PortraitAvatar id={user.avatar} size={38} /> : '🎮'}</span>
                            <span className="absolute -right-2 -bottom-2"><LevelBadge level={pulseInfo.level} tier={pulseInfo.tier} size={22} /></span>
                        </span>
                        <span className="text-left min-w-0">
                            <span className="block font-display font-extrabold text-base leading-tight truncate max-w-[140px]">{user ? user.name : 'Guest player'}</span>
                            <span className="flex items-center gap-1.5 mt-0.5">
                                <span className="text-[10px] font-black uppercase tracking-[0.14em]" style={{ color: pulseInfo.tier.from }}>{pulseInfo.tier.name}</span>
                                <span className="relative w-14 h-1.5 rounded-full bg-white/10 overflow-hidden"><span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.max(4, pulseInfo.pct * 100)}%`, background: `linear-gradient(90deg,${pulseInfo.tier.from},${pulseInfo.tier.to})` }} /></span>
                                {sparkReady && <span className="text-[10px] font-black text-yellow-300 sv-spark" title="First game today gives bonus XP">⚡</span>}
                            </span>
                        </span>
                    </button>
                    <div className="ml-auto flex items-center gap-2">
                        {!connected && <span className="text-amber-300 animate-pulse" title="Connecting to game server"><WifiOff size={17} /></span>}
                        <button onClick={toggleSound} aria-label={soundOn ? 'Mute sound' : 'Unmute sound'}
                            className={`w-9 h-9 rounded-full grid place-items-center border transition-colors ${soundOn ? 'bg-white/10 border-white/15 text-slate-100' : 'bg-white/[0.04] border-white/10 text-slate-500'}`}>
                            {soundOn ? <Volume2 size={16} /> : <VolumeX size={16} />}
                        </button>
                        <button onClick={() => (user ? navigate('/ledger') : setProfileFor(() => () => navigate('/ledger')))} className="flex items-center gap-1.5 pl-1.5 pr-3 py-1 rounded-full bg-gradient-to-b from-amber-300/25 to-amber-500/10 border border-amber-300/45 shadow-[0_0_16px_rgba(251,191,36,0.18)]">
                            <span className="w-6 h-6 rounded-full grid place-items-center bg-gradient-to-br from-yellow-200 to-amber-500 shadow-inner"><Coins size={13} className="text-amber-900" /></span>
                            <span className="font-black text-amber-200 tabular-nums">{Math.floor(Number(user?.walletBalance || 0)).toLocaleString('en-IN')}</span>
                        </button>
                    </div>
                </div>
            </header>

            <main className="max-w-3xl mx-auto space-y-5 pt-2">
                {rejoin && user && !roomCode && (
                    <div className="mx-4 flex items-center gap-3 rounded-2xl border border-emerald-300/40 bg-gradient-to-r from-emerald-500/20 to-emerald-400/5 px-4 py-3">
                        <span className="text-2xl">🎮</span>
                        <div className="flex-1 min-w-0">
                            <div className="text-[14px] font-black truncate">Your {gameByKey(rejoin.type)?.title || 'game'} room is waiting</div>
                            <div className="text-[12px] text-emerald-100/75">Room {rejoin.code} · tap to jump back in</div>
                        </div>
                        <button onClick={() => { setPending(true); socket.emit('joinRoom', { userId: user.id, roomCode: rejoin.code, userFallback: user }); setRejoin(null); }} className="h-11 px-4 rounded-xl font-black text-emerald-950 bg-gradient-to-b from-emerald-200 to-emerald-400">Rejoin</button>
                        <button onClick={() => { forgetActiveRoom(); setRejoin(null); }} aria-label="Dismiss" className="w-9 h-9 rounded-lg grid place-items-center text-white/60">✕</button>
                    </div>
                )}

                {!connected && (
                    <div className="mx-4 rounded-2xl border border-amber-400/30 bg-amber-400/10 text-amber-200 text-xs px-4 py-2.5">
                        Waking the game server… multiplayer is ready in under a minute. Solo games work right now.
                    </div>
                )}

                {/* Streak / Daily Spark / Rank Status Strip */}
                <button onClick={() => setPulseOpen(true)} className="w-[calc(100%-2rem)] mx-4 flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 bg-gradient-to-r from-amber-500/15 via-fuchsia-500/12 to-sky-500/15 border border-white/12 text-left active:scale-[0.99] transition-transform">
                    <div className="flex items-center gap-2 text-xs font-bold min-w-0">
                        {pulse.streak >= 2 ? (
                            <>
                                <Flame size={15} className="text-orange-400 shrink-0" />
                                <span className="truncate"><b className="text-amber-300">{pulse.streak} Win Streak!</b> Bonus XP multiplier active</span>
                            </>
                        ) : sparkReady ? (
                            <>
                                <Sparkles size={15} className="text-yellow-300 shrink-0" />
                                <span className="truncate"><b className="text-yellow-200">Daily Spark Ready</b> — Play any game for bonus XP!</span>
                            </>
                        ) : (
                            <>
                                <Crown size={15} className="text-amber-300 shrink-0" />
                                <span className="truncate"><b className="text-white">{pulseInfo.tier.name} Lv.{pulseInfo.level}</b> · {pulseInfo.into}/{pulseInfo.need} XP to next level</span>
                            </>
                        )}
                    </div>
                    <span className="shrink-0 text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-white/12 text-slate-100">
                        {ROUTED.size} Games
                    </span>
                </button>

                {/* Hero carousel */}
                <section className="px-4">
                    <div className="relative rounded-[28px] overflow-hidden aspect-[16/11] border border-white/15 shadow-[0_26px_55px_-18px_rgba(0,0,0,0.95)]">
                        <AnimatePresence initial={false}>
                            <motion.div key={hero.key} className="absolute inset-0 cursor-pointer"
                                initial={{ opacity: 0, scale: 1.06 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}
                                transition={{ duration: 0.6 }}
                                drag="x" dragConstraints={{ left: 0, right: 0 }} dragElastic={0.2}
                                onDragEnd={(_, info) => { if (info.offset.x < -40) goSlide(slide + 1); else if (info.offset.x > 40) goSlide(slide - 1); }}
                                onClick={() => setSheetGame(hero)}
                            >
                                <GameArt game={hero} className="absolute inset-0 w-full h-full" />
                                <div className="sv-card-sheen pointer-events-none" />
                                <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/30 to-transparent" />
                                <div className="absolute bottom-0 inset-x-0 p-5 pr-28">
                                    <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-[0.22em] px-2.5 py-1 rounded-md shadow" style={{ background: hero.accent, color: '#0b1029' }}>
                                        {hero.solo ? 'Solo Highlight' : 'Live Multiplayer'}
                                    </span>
                                    <h1 className="mt-2 text-3xl sm:text-4xl font-black leading-none drop-shadow-lg">{hero.title}</h1>
                                    <p className="text-xs sm:text-sm text-white/80 mt-1">{hero.subtitle} · {hero.players === '1' ? 'Solo' : `${hero.players} players`}</p>
                                </div>
                                <button onClick={(e) => { e.stopPropagation(); setSheetGame(hero); }}
                                    className="absolute right-[88px] bottom-6 w-10 h-10 rounded-full grid place-items-center bg-black/55 border border-white/25 text-white active:scale-95 transition-transform"
                                    aria-label={`Modes for ${hero.title}`}>
                                    <Info size={18} />
                                </button>
                                <button disabled={pending} onClick={(e) => { e.stopPropagation(); host(hero.key); }}
                                    className="sv-play-orb absolute right-4 bottom-5 w-16 h-16 rounded-full grid place-items-center text-slate-900 font-black shadow-[0_12px_28px_-4px_rgba(0,0,0,0.85)] disabled:opacity-60 active:scale-95 transition-transform"
                                    style={{ background: `radial-gradient(circle at 35% 30%, #fff, ${hero.accent} 65%)` }}
                                    aria-label={`Play ${hero.title}`}>
                                    <Play size={26} fill="currentColor" className="ml-1" />
                                </button>
                            </motion.div>
                        </AnimatePresence>
                        <div className="absolute top-3 right-3 flex gap-1.5 z-10">
                            {HERO.map((k, i) => (
                                <button key={k} onClick={() => goSlide(i)} data-fx="off" aria-label={`Show ${k}`}
                                    className={`h-1.5 rounded-full transition-all ${i === slide ? 'w-6 bg-white shadow-[0_0_8px_#fff]' : 'w-1.5 bg-white/45'}`} />
                            ))}
                        </div>
                    </div>
                </section>

                {/* Quick actions */}
                <section className="px-4 grid grid-cols-3 gap-2.5">
                    {[
                        { label: 'Play with friends', icon: Swords, grad: 'from-emerald-400 to-teal-600', on: () => setFriendsOpen(true) },
                        { label: 'Join a room', icon: LogIn, grad: 'from-sky-400 to-indigo-600', on: () => setJoinOpen(true) },
                        { label: 'Quick solo', icon: Shuffle, grad: 'from-fuchsia-400 to-pink-600', on: quickSolo },
                    ].map(a => (
                        <button key={a.label} onClick={a.on} className={`relative rounded-2xl p-3 pt-4 text-left bg-gradient-to-br ${a.grad} overflow-hidden border border-white/20 shadow-[0_14px_26px_-14px_rgba(0,0,0,0.9)] active:scale-95 transition-transform`}>
                            <span className="absolute -right-3 -top-3 w-14 h-14 rounded-full bg-white/20" />
                            <a.icon size={22} className="relative" />
                            <span className="relative block mt-2 text-[13px] font-extrabold leading-tight">{a.label}</span>
                        </button>
                    ))}
                </section>

                {/* Search + Category Filter Bar */}
                <section className="px-4 space-y-2.5">
                    <div className="relative">
                        <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder={`Search ${ROUTED.size} games (Ludo, Rummy, Battle Royale, 2048...)`}
                            className="w-full h-11 pl-10 pr-10 rounded-2xl bg-slate-900/90 border border-white/12 text-sm text-white placeholder-slate-400 outline-none focus:border-violet-400/70 transition-colors"
                        />
                        {searchQuery && (
                            <button onClick={() => setSearchQuery('')} aria-label="Clear search"
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-white/10 grid place-items-center text-slate-300">
                                <X size={14} />
                            </button>
                        )}
                    </div>
                    <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                        {FILTER_TABS.map(tab => {
                            const active = activeCategory === tab.key;
                            return (
                                <button key={tab.key} onClick={() => { playSound('tap', { shakeScreen: false }); setActiveCategory(tab.key); }}
                                    className={`shrink-0 px-3.5 py-1.5 rounded-full text-xs font-extrabold transition-all border ${active ? 'bg-gradient-to-r from-violet-500 to-fuchsia-500 text-white border-white/25 shadow-[0_4px_14px_rgba(139,92,246,0.45)]' : 'bg-white/[0.05] text-slate-300 border-white/10 hover:bg-white/10'}`}>
                                    {tab.label}
                                </button>
                            );
                        })}
                    </div>
                </section>

                {/* Filtered Grid OR Shelves */}
                {isFiltering ? (
                    <section className="px-4">
                        <div className="flex items-center justify-between mb-3">
                            <h2 className="text-lg font-extrabold">
                                {filteredGames.length} {filteredGames.length === 1 ? 'Game' : 'Games'} Found
                            </h2>
                            <button onClick={() => { setActiveCategory('all'); setSearchQuery(''); }} className="text-xs font-bold text-violet-300">
                                Reset filters
                            </button>
                        </div>
                        {filteredGames.length === 0 ? (
                            <div className="rounded-2xl p-8 text-center bg-white/[0.04] border border-white/10 text-slate-400 text-sm">
                                No matching games found. Try another keyword or tap Reset filters.
                            </div>
                        ) : (
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                                {filteredGames.map((g, i) => <GameCard key={g.key} g={g} i={i} onOpen={setSheetGame} isFav={favKeys.includes(g.key)} grid />)}
                            </div>
                        )}
                    </section>
                ) : (
                    <>
                        {favKeys.length > 0 && (
                            <section>
                                <div className="px-4 flex items-end justify-between mb-2.5">
                                    <div>
                                        <h2 className="text-xl font-extrabold leading-tight flex items-center gap-1.5">
                                            <Heart size={18} className="text-rose-400 fill-rose-400" /> Pinned Favorites
                                        </h2>
                                        <p className="text-xs text-slate-400">Your starred games</p>
                                    </div>
                                    <ChevronRight size={18} className="text-slate-500" />
                                </div>
                                <div className="flex gap-3 overflow-x-auto no-scrollbar px-4 pb-2 snap-x snap-mandatory">
                                    {favKeys.map((k, i) => gameByKey(k) && <GameCard key={`fav-${k}`} g={gameByKey(k)} i={i} onOpen={setSheetGame} isFav />)}
                                </div>
                            </section>
                        )}

                        {recentKeys.length > 0 && (
                            <section>
                                <div className="px-4 flex items-end justify-between mb-2.5">
                                    <div>
                                        <h2 className="text-xl font-extrabold leading-tight">Jump Back In</h2>
                                        <p className="text-xs text-slate-400">Your recently played games</p>
                                    </div>
                                    <ChevronRight size={18} className="text-slate-500" />
                                </div>
                                <div className="flex gap-3 overflow-x-auto no-scrollbar px-4 pb-2 snap-x snap-mandatory">
                                    {recentKeys.map((k, i) => gameByKey(k) && <GameCard key={`recent-${k}`} g={gameByKey(k)} i={i} onOpen={setSheetGame} isFav={favKeys.includes(k)} />)}
                                </div>
                            </section>
                        )}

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
                                    {shelf.keys.filter(k => ROUTED.has(k)).map((k, i) => gameByKey(k) && <GameCard key={k} g={gameByKey(k)} i={i} onOpen={setSheetGame} isFav={favKeys.includes(k)} />)}
                                </div>
                            </section>
                        ))}
                    </>
                )}
            </main>

            {/* Bottom nav */}
            <nav className="fixed bottom-0 inset-x-0 z-30 pb-[max(env(safe-area-inset-bottom),10px)] pt-2 px-4 bg-gradient-to-t from-[#070b18] via-[#070b18]/95 to-transparent">
                <div className="max-w-md mx-auto grid grid-cols-4 gap-1 p-1.5 rounded-[22px] bg-slate-900/[0.97] border border-white/15 shadow-[0_14px_30px_rgba(0,0,0,0.8)]">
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
                        <div className="absolute inset-0 bg-black/75" onClick={() => setSheetGame(null)} />
                        <motion.div
                            initial={{ y: 60, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 60, opacity: 0 }}
                            transition={{ type: 'spring', damping: 26, stiffness: 300 }}
                            className="relative w-full sm:max-w-md rounded-t-[28px] sm:rounded-[28px] overflow-hidden bg-slate-950 border border-white/15 pb-[env(safe-area-inset-bottom)] shadow-[0_25px_60px_rgba(0,0,0,0.9)]"
                        >
                            <div className="relative h-52">
                                <GameArt game={sheetGame} className="absolute inset-0 w-full h-full" />
                                <div className="sv-card-sheen pointer-events-none" />
                                <div className="absolute inset-0 bg-gradient-to-t from-slate-950 to-transparent" />
                                <button onClick={() => {
                                    playSound('pop', { shakeScreen: false });
                                    setFavKeys(toggleFavGame(sheetGame.key));
                                }}
                                    aria-label={favKeys.includes(sheetGame.key) ? 'Remove from favorites' : 'Add to favorites'}
                                    className={`absolute top-3 left-3 p-2 rounded-full border transition-colors ${favKeys.includes(sheetGame.key) ? 'bg-rose-500/85 border-rose-300 text-white' : 'bg-black/55 border-white/15 text-white/80'}`}>
                                    <Heart size={18} className={favKeys.includes(sheetGame.key) ? 'fill-white' : ''} />
                                </button>
                                <button onClick={() => setSheetGame(null)} className="absolute top-3 right-3 p-2 rounded-full bg-black/55 border border-white/15" aria-label="Close"><X size={18} /></button>
                            </div>
                            <div className="px-5 pb-5 -mt-8 relative">
                                <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                        <h3 className="text-3xl font-black leading-none">{sheetGame.title}</h3>
                                        <p className="text-sm mt-1 font-semibold" style={{ color: sheetGame.accent }}>{sheetGame.subtitle} · {sheetGame.players === '1' ? 'Solo' : `${sheetGame.players} players`}</p>
                                    </div>
                                    {bestFor(sheetGame.key) && (
                                        <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-400/15 border border-amber-300/35 text-[11px] font-black text-amber-200">
                                            <Crown size={12} className="text-amber-300" /> {bestFor(sheetGame.key)}
                                        </span>
                                    )}
                                </div>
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
                                {sheetGame.bots && (
                                    <button onClick={() => launchOfflineGame(`${sheetGame.route}?mode=bots`, sheetGame.key)}
                                        className="mt-2.5 w-full py-3 rounded-2xl font-extrabold text-sm bg-gradient-to-r from-violet-500/25 to-sky-500/25 border border-violet-300/35 text-white flex items-center justify-center gap-2">
                                        🤖 Practice vs AI Bots — works offline
                                    </button>
                                )}
                                {sheetGame.soloBot && (
                                    <button onClick={() => launchOfflineGame(`${sheetGame.route}?mode=solo`, sheetGame.key)}
                                        className="mt-2.5 w-full py-3 rounded-2xl font-extrabold text-sm bg-gradient-to-r from-emerald-500/25 to-teal-500/25 border border-emerald-300/35 text-white flex items-center justify-center gap-2">
                                        🤖 Solo vs AI Bots — works offline
                                    </button>
                                )}
                                {sheetGame.pass && (
                                    <div className="mt-3 rounded-2xl bg-white/[0.04] border border-white/10 p-3">
                                        <div className="text-xs font-bold text-slate-300 mb-2">📱 Pass &amp; Play — friends on this phone, offline</div>
                                        <div className="flex gap-2">
                                            {[2, 3, 4].filter(n => n <= sheetGame.pass).map(n => (
                                                <button key={n} onClick={() => launchOfflineGame(`${sheetGame.route}?mode=pass&players=${n}`, sheetGame.key)}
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
                                                <button key={n} onClick={() => launchOfflineGame(`${sheetGame.route}?mode=cpu&bots=${n}`, sheetGame.key)}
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
                        <div className="absolute inset-0 bg-black/75" onClick={() => setJoinOpen(false)} />
                        <motion.form onSubmit={join} initial={{ scale: 0.9 }} animate={{ scale: 1 }} className="relative w-full max-w-sm rounded-3xl p-6 bg-slate-900 border border-white/15 text-center shadow-2xl">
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

            {/* Play with friends picker */}
            <AnimatePresence>
                {friendsOpen && (
                    <motion.div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                        <div className="absolute inset-0 bg-black/75" onClick={() => setFriendsOpen(false)} />
                        <motion.div initial={{ y: 60, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 60, opacity: 0 }}
                            transition={{ type: 'spring', damping: 26, stiffness: 300 }}
                            className="relative w-full sm:max-w-md rounded-t-[28px] sm:rounded-[28px] p-5 bg-slate-950 border border-white/15 pb-[max(env(safe-area-inset-bottom),20px)] max-h-[82vh] flex flex-col">
                            <div className="flex items-center justify-between">
                                <div>
                                    <h3 className="text-xl font-black flex items-center gap-2"><Swords size={18} className="text-emerald-300" /> Play with friends</h3>
                                    <p className="text-xs text-slate-400">Create a room or join with a 5-letter code</p>
                                </div>
                                <button onClick={() => setFriendsOpen(false)} className="p-2 rounded-full bg-white/10 border border-white/15" aria-label="Close"><X size={16} /></button>
                            </div>
                            <div className="mt-3 grid grid-cols-2 gap-2.5 overflow-y-auto no-scrollbar pr-0.5">
                                {GAMES.filter(g => !g.solo || g.friends).map(g => (
                                    <button key={g.key} onClick={() => { setFriendsOpen(false); setSheetGame(g); }}
                                        className="relative h-24 rounded-2xl overflow-hidden text-left border border-white/15 active:scale-95 transition-transform">
                                        <GameArt game={g} className="absolute inset-0 w-full h-full" />
                                        <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/35 to-transparent" />
                                        <div className="relative h-full p-2.5 flex flex-col justify-between">
                                            <span className="self-start text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-black/60 text-white/90">{g.players}P</span>
                                            <div>
                                                <div className="font-display font-extrabold text-sm leading-tight">{g.title}</div>
                                                <div className="text-[10px] text-white/70 truncate">{g.subtitle}</div>
                                            </div>
                                        </div>
                                    </button>
                                ))}
                            </div>
                            <button onClick={() => { setFriendsOpen(false); setJoinOpen(true); }}
                                className="mt-3 w-full py-3 rounded-2xl font-bold bg-white/10 border border-white/15 text-sky-200 flex items-center justify-center gap-2">
                                <LogIn size={16} /> Have a room code? Join now
                            </button>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* SV Pulse Rank & Stats modal */}
            <AnimatePresence>
                {pulseOpen && (
                    <motion.div className="fixed inset-0 z-50 grid place-items-center px-5" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                        <div className="absolute inset-0 bg-black/75" onClick={() => setPulseOpen(false)} />
                        <motion.div initial={{ scale: 0.9, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9, y: 20 }}
                            className="relative w-full max-w-sm rounded-[28px] p-5 bg-gradient-to-b from-[#1e1b4b] to-[#0b1029] border border-white/15 shadow-2xl">
                            <button onClick={() => setPulseOpen(false)} className="absolute top-3.5 right-3.5 p-2 rounded-full bg-white/10 border border-white/15" aria-label="Close"><X size={16} /></button>
                            <div className="flex items-center gap-3.5">
                                <LevelBadge level={pulseInfo.level} tier={pulseInfo.tier} size={52} />
                                <div className="min-w-0">
                                    <div className="text-[10px] font-black uppercase tracking-[0.22em]" style={{ color: pulseInfo.tier.from }}>{pulseInfo.tier.name} Tier</div>
                                    <h3 className="text-2xl font-black leading-tight">SV Pulse Lv.{pulseInfo.level}</h3>
                                    <div className="text-xs text-slate-300 tabular-nums">{pulseInfo.into} / {pulseInfo.need} XP to Lv.{pulseInfo.level + 1}</div>
                                </div>
                            </div>
                            <div className="mt-3 h-2.5 rounded-full bg-white/10 overflow-hidden">
                                <div className="h-full rounded-full" style={{ width: `${Math.max(4, pulseInfo.pct * 100)}%`, background: `linear-gradient(90deg,${pulseInfo.tier.from},${pulseInfo.tier.to})` }} />
                            </div>
                            <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                                <div className="rounded-2xl bg-white/[0.06] border border-white/10 p-2.5">
                                    <div className="text-lg font-black text-white tabular-nums">{pulse.games}</div>
                                    <div className="text-[10px] font-bold uppercase text-slate-400">Played</div>
                                </div>
                                <div className="rounded-2xl bg-white/[0.06] border border-white/10 p-2.5">
                                    <div className="text-lg font-black text-emerald-300 tabular-nums">{pulse.wins}</div>
                                    <div className="text-[10px] font-bold uppercase text-slate-400">Wins</div>
                                </div>
                                <div className="rounded-2xl bg-white/[0.06] border border-white/10 p-2.5">
                                    <div className="text-lg font-black text-amber-300 tabular-nums">{pulse.bestStreak || 0}</div>
                                    <div className="text-[10px] font-bold uppercase text-slate-400">Best Streak</div>
                                </div>
                            </div>
                            <div className="mt-4">
                                <div className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 mb-2">Tier Roadmap</div>
                                <div className="grid grid-cols-3 gap-1.5">
                                    {TIERS.map(t => {
                                        const reached = pulseInfo.level >= t.min;
                                        return (
                                            <div key={t.name} className={`rounded-xl px-2 py-1.5 border text-center ${reached ? 'bg-white/10 border-white/25' : 'bg-white/[0.03] border-white/5 opacity-50'}`}>
                                                <div className="text-[11px] font-black" style={{ color: t.from }}>{t.name}</div>
                                                <div className="text-[10px] text-slate-300">Lv.{t.min}+</div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* First-time player setup */}
            <AnimatePresence>
                {profileFor !== null && (
                    <motion.div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                        <div className="absolute inset-0 bg-black/75" onClick={() => setProfileFor(null)} />
                        <motion.div initial={{ y: 60 }} animate={{ y: 0 }} className="relative w-full sm:max-w-md rounded-t-[28px] sm:rounded-[28px] p-6 bg-slate-950 border border-white/15 pb-[max(env(safe-area-inset-bottom),24px)]">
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
