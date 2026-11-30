import React, { useEffect, useState } from 'react';
import { ArrowLeft, Lock, Trophy, Target, Info, BookOpen, Users, X, Gift, Check, UserPlus, LogIn, Loader2 } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { playSound } from '../../utils/audio';
import { PlayingCard } from './Cards';
import { ChipBadge, ChipIcon, Avatar } from './common';
import {
    TIERS, tierMin, xpForLevel, SPIN_PRIZES, canSpinToday, markSpun, msToMidnight,
    MISSIONS, loadMissions, claimMission, claimableCount, START_CHIPS,
} from './profile';
import { MeldRules } from './MeldTable';
import { IndianRules } from './IndianTable';

const HERO = [
    { id: 'h1', r: 1, s: 'S' }, { id: 'h2', r: 13, s: 'H' }, { id: 'h3', r: 0, s: 'X', joker: true }, { id: 'h4', r: 12, s: 'D' }, { id: 'h5', r: 7, s: 'C' },
];
const fmtTime = (ms) => {
    const m = Math.max(0, Math.floor(ms / 60000));
    return `${Math.floor(m / 60)}h ${m % 60}m`;
};

export default function Lobby({ me, chips, setChips, canRefill, profile, mode, setMode, players, setPlayers, onPlay, onBack, onCreateRoom, onJoinRoom, friendsBusy }) {
    const [sheet, setSheet] = useState(null);
    const [code, setCode] = useState('');
    const [missions, setMissions] = useState(loadMissions);
    const [spinOk, setSpinOk] = useState(canSpinToday);
    const [, setNow] = useState(0);
    useEffect(() => {
        const t = setInterval(() => setNow((x) => x + 1), 30000);
        return () => clearInterval(t);
    }, []);
    const need = xpForLevel(profile.level);
    const ready = claimableCount(missions);
    const doneCount = MISSIONS.filter((m) => missions.claimed[m.id]).length;

    const pickTier = (t) => {
        if (profile.level < t.level) { playSound('error', { shakeScreen: false }); return; }
        if (chips < tierMin(t, mode)) { playSound('error', { shakeScreen: false }); return; }
        playSound('coin', { shakeScreen: false });
        onPlay(t);
    };

    return (
        <div className="fixed inset-0 flex flex-col text-white select-none bg-[radial-gradient(ellipse_at_top,#23704a_0%,#0d3b26_45%,#04140c_100%)]">
            {/* header */}
            <header className="flex items-center gap-2.5 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2 shrink-0 bg-gradient-to-b from-[#3a2212] to-[#2a170b] border-b-2 border-[#f3d9a4]/20 shadow-[0_6px_14px_rgba(0,0,0,0.35)]">
                <button onClick={onBack} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Back"><ArrowLeft size={20} /></button>
                <Avatar p={{ avatar: me.avatar, color: '#facc15' }} size={42} level={profile.level} />
                <div className="flex-1 min-w-0">
                    <div className="flex items-baseline gap-1.5">
                        <span className="font-display font-extrabold text-[15px] truncate">{me.name}</span>
                        <span className="text-[11px] font-black text-sky-200">Lvl {profile.level}</span>
                    </div>
                    <div className="mt-1 h-2.5 rounded-full bg-black/45 border border-white/10 overflow-hidden">
                        <motion.div className="h-full rounded-full bg-gradient-to-r from-lime-300 to-emerald-500" initial={false} animate={{ width: `${Math.min(100, (profile.xp / need) * 100)}%` }} />
                    </div>
                    <div className="text-[9px] font-bold text-white/55 mt-0.5">{profile.xp} / {need} XP</div>
                </div>
                <ChipBadge chips={chips} small />
            </header>

            <div className="flex-1 overflow-y-auto no-scrollbar px-4 pb-[max(env(safe-area-inset-bottom),16px)]">
                <div className="max-w-md mx-auto">
                    {/* hero */}
                    <div className="relative h-[132px] mt-2">
                        <div className="absolute inset-x-6 bottom-0 h-12 rounded-[50%] bg-[radial-gradient(ellipse_at_center,rgba(0,0,0,0.5),transparent_70%)]" />
                        {HERO.map((c, i) => (
                            <motion.div key={c.id} className="absolute left-1/2 top-3 drop-shadow-[0_10px_14px_rgba(0,0,0,0.5)]"
                                initial={{ rotate: 0, y: 26, opacity: 0 }} animate={{ rotate: (i - 2) * 13, y: Math.abs(i - 2) * 6, opacity: 1 }}
                                transition={{ delay: 0.07 * i, type: 'spring', stiffness: 160, damping: 16 }}
                                style={{ marginLeft: -32, transformOrigin: '50% 160%' }}>
                                <PlayingCard card={c} wr={7} w={64} />
                            </motion.div>
                        ))}
                    </div>
                    <div className="text-center -mt-1">
                        <div className="font-display font-black text-[28px] tracking-tight leading-none">SV Rummy</div>
                        <div className="mt-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-300/15 border border-amber-200/30 text-amber-100 text-[11px] font-bold">
                            <Info size={12} /> Coins from your SV wallet · no real money
                        </div>
                    </div>

                    {/* play with friends (online, room code) */}
                    {onCreateRoom && (
                        <div className="mt-4 rounded-2xl p-[1.5px] bg-gradient-to-br from-emerald-300 via-emerald-500/60 to-sky-400/70 shadow-[0_10px_24px_-10px_rgba(16,185,129,0.7)]">
                            <div className="rounded-[15px] bg-gradient-to-b from-[#0f3d29] to-[#082417] px-3.5 py-3">
                                <div className="flex items-center gap-2">
                                    <Users size={18} className="text-emerald-300" />
                                    <div className="flex-1 min-w-0">
                                        <div className="font-display font-extrabold text-[16px] leading-tight">Play with friends</div>
                                        <div className="text-[11px] font-semibold text-emerald-100/70">13-Card Rummy online · voice chat · any city</div>
                                    </div>
                                </div>
                                <button onClick={onCreateRoom} disabled={friendsBusy}
                                    className="mt-2.5 w-full min-h-[48px] rounded-xl font-display font-black text-[16px] text-emerald-950 bg-gradient-to-b from-emerald-200 to-emerald-400 shadow-[0_4px_0_#065f46] flex items-center justify-center gap-2 active:translate-y-[2px] disabled:opacity-60">
                                    {friendsBusy ? <Loader2 size={18} className="animate-spin" /> : <UserPlus size={18} />} {friendsBusy ? 'Connecting…' : 'Create a room'}
                                </button>
                                <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (code.trim().length === 5) onJoinRoom(code.trim().toUpperCase()); }}>
                                    <input value={code} onChange={(e) => setCode(e.target.value.replace(/[^a-z0-9]/gi, '').slice(0, 5).toUpperCase())}
                                        placeholder="Friend's code" inputMode="text" autoCapitalize="characters" spellCheck={false}
                                        className="flex-1 min-w-0 h-[46px] px-3 rounded-xl bg-black/40 border border-white/15 font-mono font-black tracking-[0.35em] text-[16px] text-amber-100 placeholder:tracking-normal placeholder:font-sans placeholder:font-semibold placeholder:text-white/40 outline-none focus:border-emerald-300" />
                                    <button type="submit" disabled={code.trim().length !== 5 || friendsBusy}
                                        className="h-[46px] px-4 rounded-xl font-black bg-white/12 border border-white/25 flex items-center gap-1.5 disabled:opacity-40"><LogIn size={16} /> Join</button>
                                </form>
                            </div>
                        </div>
                    )}

                    {/* mode */}
                    <div className="mt-4 grid grid-cols-2 gap-1 p-1 rounded-2xl bg-black/30 border border-white/10">
                        {[['meld', 'Meld Rummy', 'Lay melds · play out'], ['indian', '13-Card Rummy', 'Declare · points']].map(([k, t, s]) => (
                            <button key={k} onClick={() => setMode(k)}
                                className={`relative py-2 rounded-xl transition ${mode === k ? 'bg-gradient-to-b from-amber-300 to-amber-500 text-amber-950 shadow-lg' : 'text-white/80'}`}>
                                <div className="font-extrabold text-[14px] leading-tight">{t}</div>
                                <div className={`text-[10px] font-semibold ${mode === k ? 'text-amber-900/80' : 'text-white/50'}`}>{s}</div>
                                {k === 'meld' && <span className="absolute -top-1.5 right-2 px-1.5 rounded-full bg-rose-500 text-white text-[8px] font-black tracking-wider">NEW</span>}
                            </button>
                        ))}
                    </div>

                    {/* players */}
                    <div className="mt-3 flex items-center gap-2">
                        <span className="flex items-center gap-1 text-[11px] font-black tracking-wider text-emerald-100/70"><Users size={13} /> PLAYERS</span>
                        <div className="flex-1 grid grid-cols-3 gap-1.5">
                            {[2, 3, 4].map((k) => (
                                <button key={k} onClick={() => setPlayers(k)}
                                    className={`py-1.5 rounded-xl border text-[12px] font-extrabold transition ${players === k ? 'bg-emerald-400/90 text-emerald-950 border-emerald-100/70' : 'bg-white/5 border-white/15'}`}>
                                    {k} <span className="font-semibold opacity-75">· {k - 1} bot{k > 2 ? 's' : ''}</span>
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* tables */}
                    <div className="mt-4 flex items-end justify-between">
                        <div className="font-display font-extrabold text-lg">Tables</div>
                        <div className="flex items-center gap-1 text-[11px] font-bold text-amber-200"><Trophy size={13} /> {profile.trophies} trophies</div>
                    </div>
                    <div className="mt-2 grid grid-cols-3 gap-2.5">
                        {TIERS.map((t, i) => {
                            const lockedLv = profile.level < t.level;
                            const min = tierMin(t, mode);
                            const poor = chips < min;
                            const [c1, c2, c3] = t.theme;
                            return (
                                <motion.button key={t.id} whileTap={{ scale: 0.96 }} onClick={() => pickTier(t)}
                                    className="relative rounded-[20px] p-[3px] text-left shadow-[0_10px_18px_-6px_rgba(0,0,0,0.6)]"
                                    style={{ background: `linear-gradient(180deg, #fff8e6, ${c1})` }}>
                                    <div className="rounded-[17px] overflow-hidden flex flex-col h-full" style={{ background: `linear-gradient(180deg, ${c2}, ${c3})` }}>
                                        <div className="relative h-[74px] grid place-items-center">
                                            <span className="absolute left-1.5 top-1.5 w-6 h-6 rounded-full grid place-items-center text-[12px] font-black bg-[#fff8e6] text-[#3b2a12] border-2" style={{ borderColor: c1 }}>{i + 1}</span>
                                            <div className="relative h-[54px] w-[70px]">
                                                {[0, 1, 2].map((k) => (
                                                    <div key={k} className="absolute left-1/2 top-0 drop-shadow-[0_3px_4px_rgba(0,0,0,0.45)]" style={{ marginLeft: -15, transform: `rotate(${(k - 1) * 16}deg)`, transformOrigin: '50% 140%' }}>
                                                        <PlayingCard card={[{ id: 'a', r: 1, s: 'S' }, { id: 'b', r: 12 + (i > 0 ? 1 : 0), s: 'H' }, { id: 'c', r: 10 + i, s: 'D' }][k]} wr={-1} w={30} />
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                        <div className="text-center font-display font-black text-[15px] leading-none" style={{ color: '#fff8e6' }}>{t.name}</div>
                                        <div className="mt-1.5 mx-2 flex items-center justify-center gap-1 rounded-lg bg-black/25 py-0.5 text-[12px] font-black text-amber-200">
                                            <Trophy size={12} /> {t.trophies}
                                        </div>
                                        <div className="m-2 mt-1.5 rounded-xl bg-black/40 border border-white/15 py-1.5 flex items-center justify-center gap-1 text-[13px] font-black">
                                            <ChipIcon size={15} /> {mode === 'meld' ? t.entry : `${t.stake}/pt`}
                                        </div>
                                    </div>
                                    {(lockedLv || poor) && (
                                        <div className="absolute inset-[3px] rounded-[17px] bg-black/55 grid place-items-center text-center px-2">
                                            <div>
                                                <Lock size={20} className="mx-auto text-white/85" />
                                                <div className="mt-1 text-[10px] font-bold text-white/85 leading-tight">{lockedLv ? `Unlocks at level ${t.level}` : `Need ${min} chips`}</div>
                                            </div>
                                        </div>
                                    )}
                                </motion.button>
                            );
                        })}
                    </div>
                    <div className="mt-1.5 text-[10px] text-white/45 text-center">
                        {mode === 'meld' ? 'Entry fee per round · winner takes every entry' : 'Chips per point · max loss 80 points per round'}
                    </div>

                    {/* spin + missions */}
                    <div className="mt-4 grid grid-cols-2 gap-2.5">
                        <button onClick={() => setSheet('spin')} className="relative rounded-2xl p-3 text-left bg-gradient-to-b from-fuchsia-500/35 to-indigo-700/40 border border-white/15 overflow-hidden">
                            <MiniWheel size={46} />
                            <div className="mt-1.5 font-extrabold text-[14px]">Daily spin</div>
                            <div className="text-[11px] font-semibold text-white/70">{spinOk ? 'Free spin ready!' : `Next in ${fmtTime(msToMidnight())}`}</div>
                            {spinOk && <span className="absolute right-2 top-2 w-5 h-5 rounded-full bg-rose-500 grid place-items-center text-[11px] font-black">!</span>}
                        </button>
                        <button onClick={() => setSheet('missions')} className="relative rounded-2xl p-3 text-left bg-gradient-to-b from-orange-500/35 to-rose-700/40 border border-white/15">
                            <div className="w-[46px] h-[46px] rounded-full grid place-items-center bg-gradient-to-b from-amber-200 to-orange-500 border-2 border-white/70 shadow"><Target size={24} className="text-orange-950" /></div>
                            <div className="mt-1.5 font-extrabold text-[14px]">Missions</div>
                            <div className="text-[11px] font-semibold text-white/70">{ready ? `${ready} reward${ready > 1 ? 's' : ''} to claim` : `${doneCount}/${MISSIONS.length} done today`}</div>
                            {ready > 0 && <span className="absolute right-2 top-2 w-5 h-5 rounded-full bg-rose-500 grid place-items-center text-[11px] font-black">{ready}</span>}
                        </button>
                    </div>

                    <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                        {[['Games', profile.games], ['Wins', profile.wins], ['Trophies', profile.trophies]].map(([k, v]) => (
                            <div key={k} className="rounded-xl bg-black/25 border border-white/10 py-1.5">
                                <div className="text-[15px] font-black">{v}</div>
                                <div className="text-[10px] font-bold text-white/50">{k}</div>
                            </div>
                        ))}
                    </div>

                    <button onClick={() => setSheet('rules')} className="mt-3 w-full flex items-center justify-center gap-2 py-3 rounded-2xl bg-black/25 border border-white/10 font-bold text-[13px]">
                        <BookOpen size={15} /> How to play {mode === 'meld' ? 'Meld Rummy' : '13-Card Rummy'}
                    </button>
                    {canRefill && chips < TIERS[0].entry && (
                        <button onClick={() => { setChips(START_CHIPS); playSound('coin', { shakeScreen: false }); }} className="mt-2 w-full py-2.5 rounded-2xl bg-white/10 border border-white/15 font-bold text-[13px] flex items-center justify-center gap-1.5">
                            <Gift size={15} /> Refill {START_CHIPS.toLocaleString('en-IN')} practice chips
                        </button>
                    )}
                    <div className="mt-3 text-center text-[10px] text-white/45">The table opens in landscape — turn your phone sideways.</div>
                    <div className="h-4" />
                </div>
            </div>

            <AnimatePresence>
                {sheet && (
                    <motion.div key={sheet} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                        className="fixed inset-0 z-50 grid place-items-center bg-black/65 p-4" onClick={(e) => { if (e.target === e.currentTarget) setSheet(null); }}>
                        {sheet === 'spin' && <SpinSheet spinOk={spinOk} onClose={() => setSheet(null)} onWin={(v) => { setChips((c) => c + v, 'spin'); markSpun(); setSpinOk(false); }} />}
                        {sheet === 'missions' && (
                            <MissionsSheet missions={missions} onClose={() => setSheet(null)}
                                onClaim={(m) => { setMissions(claimMission(m.id)); setChips((c) => c + m.reward, 'mission'); playSound('coin', { shakeScreen: false }); }} />
                        )}
                        {sheet === 'rules' && (mode === 'meld' ? <MeldRules onClose={() => setSheet(null)} /> : <IndianRules onClose={() => setSheet(null)} />)}
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}

const WHEEL_COLORS = ['#f43f5e', '#f59e0b', '#22c55e', '#06b6d4', '#8b5cf6', '#ec4899', '#eab308', '#3b82f6'];
function wheelPaths(r) {
    return SPIN_PRIZES.map((v, i) => {
        const a0 = ((i * 45 - 90) * Math.PI) / 180, a1 = (((i + 1) * 45 - 90) * Math.PI) / 180;
        return { d: `M0 0 L${r * Math.cos(a0)} ${r * Math.sin(a0)} A${r} ${r} 0 0 1 ${r * Math.cos(a1)} ${r * Math.sin(a1)} Z`, v, i, mid: i * 45 + 22.5 };
    });
}
function MiniWheel({ size }) {
    return (
        <svg width={size} height={size} viewBox="-50 -50 100 100">
            <circle r="49" fill="#3b0764" stroke="#fde68a" strokeWidth="3" />
            {wheelPaths(44).map((p) => <path key={p.i} d={p.d} fill={WHEEL_COLORS[p.i]} stroke="#fff" strokeWidth="1" />)}
            <circle r="9" fill="#fde68a" stroke="#92400e" strokeWidth="2" />
        </svg>
    );
}

function SpinSheet({ spinOk, onClose, onWin }) {
    const [rot, setRot] = useState(0);
    const [spinning, setSpinning] = useState(false);
    const [prize, setPrize] = useState(null);
    const spin = () => {
        if (!spinOk || spinning) return;
        const k = Math.floor(Math.random() * SPIN_PRIZES.length);
        setSpinning(true);
        playSound('dice', { shakeScreen: false });
        setRot(360 * 6 - (k * 45 + 22.5));
        setTimeout(() => {
            setSpinning(false);
            setPrize(SPIN_PRIZES[k]);
            onWin(SPIN_PRIZES[k]);
            playSound('coin', { shakeScreen: false });
        }, 3700);
    };
    return (
        <motion.div initial={{ scale: 0.9 }} animate={{ scale: 1 }} className="relative w-full max-w-sm rounded-3xl p-5 text-center bg-gradient-to-b from-[#2e1065] to-[#120526] border border-fuchsia-200/25 shadow-2xl">
            <button onClick={onClose} className="absolute right-3 top-3 w-8 h-8 rounded-full grid place-items-center bg-white/10" aria-label="Close"><X size={16} /></button>
            <div className="font-display font-extrabold text-xl">Daily free spin</div>
            <div className="text-[12px] text-white/60">One spin every day · coins go to your wallet</div>
            <div className="relative mx-auto mt-4" style={{ width: 240, height: 240 }}>
                <div className="absolute left-1/2 -top-1 -translate-x-1/2 z-10 w-0 h-0 border-l-[12px] border-r-[12px] border-t-[22px] border-l-transparent border-r-transparent border-t-amber-300 drop-shadow" />
                <motion.svg width="240" height="240" viewBox="-50 -50 100 100" animate={{ rotate: rot }} transition={{ duration: 3.6, ease: [0.15, 0.85, 0.25, 1] }}>
                    <circle r="49.5" fill="#3b0764" stroke="#fde68a" strokeWidth="2" />
                    {wheelPaths(46).map((p) => (
                        <g key={p.i}>
                            <path d={p.d} fill={WHEEL_COLORS[p.i]} stroke="#fff" strokeWidth="0.6" />
                            <text transform={`rotate(${p.mid}) translate(0 -31) rotate(0)`} textAnchor="middle" fontSize="7.5" fontWeight="900" fill="#fff" style={{ paintOrder: 'stroke' }} stroke="rgba(0,0,0,0.35)" strokeWidth="1">{p.v}</text>
                        </g>
                    ))}
                    {Array.from({ length: 16 }, (_, i) => <circle key={i} cx={47.5 * Math.cos((i * 22.5 * Math.PI) / 180)} cy={47.5 * Math.sin((i * 22.5 * Math.PI) / 180)} r="1.2" fill="#fff7d6" />)}
                    <circle r="9" fill="#fde68a" stroke="#92400e" strokeWidth="2" />
                </motion.svg>
            </div>
            {prize ? (
                <div className="mt-4 text-lg font-black text-amber-200 flex items-center justify-center gap-1.5"><ChipIcon size={20} /> +{prize} chips!</div>
            ) : (
                <button onClick={spin} disabled={!spinOk || spinning}
                    className={`mt-4 w-full py-3 rounded-2xl font-extrabold text-amber-950 bg-gradient-to-b from-amber-300 to-amber-500 shadow-[0_4px_0_rgba(0,0,0,0.35)] ${!spinOk || spinning ? 'opacity-50' : ''}`}>
                    {spinning ? 'Spinning…' : spinOk ? 'Spin!' : `Come back in ${fmtTime(msToMidnight())}`}
                </button>
            )}
        </motion.div>
    );
}

function MissionsSheet({ missions, onClose, onClaim }) {
    return (
        <motion.div initial={{ scale: 0.9 }} animate={{ scale: 1 }} className="relative w-full max-w-sm max-h-full overflow-y-auto no-scrollbar rounded-3xl p-5 bg-gradient-to-b from-[#3a1d0c] to-[#1a0c05] border border-amber-200/25 shadow-2xl">
            <button onClick={onClose} className="absolute right-3 top-3 w-8 h-8 rounded-full grid place-items-center bg-white/10" aria-label="Close"><X size={16} /></button>
            <div className="font-display font-extrabold text-xl">Daily missions</div>
            <div className="text-[12px] text-white/60">New missions every day · rewards go to your wallet</div>
            <div className="mt-3 space-y-2">
                {MISSIONS.map((m) => {
                    const prog = Math.min(m.goal, missions.progress[m.event] || 0);
                    const done = prog >= m.goal;
                    const claimed = !!missions.claimed[m.id];
                    return (
                        <div key={m.id} className="rounded-2xl bg-white/5 border border-white/10 p-3 flex items-center gap-3">
                            <div className="flex-1 min-w-0">
                                <div className="text-[13px] font-bold">{m.text}</div>
                                <div className="mt-1.5 h-2 rounded-full bg-black/40 overflow-hidden">
                                    <div className="h-full rounded-full bg-gradient-to-r from-amber-300 to-orange-500" style={{ width: `${(prog / m.goal) * 100}%` }} />
                                </div>
                                <div className="mt-0.5 text-[10px] font-bold text-white/55">{prog}/{m.goal}</div>
                            </div>
                            {claimed ? (
                                <span className="w-[74px] py-2 rounded-xl bg-emerald-500/20 text-emerald-200 text-[12px] font-black flex items-center justify-center gap-1"><Check size={14} /> Done</span>
                            ) : (
                                <button onClick={() => done && onClaim(m)} disabled={!done}
                                    className={`w-[74px] py-2 rounded-xl text-[12px] font-black flex items-center justify-center gap-1 ${done ? 'bg-gradient-to-b from-amber-300 to-amber-500 text-amber-950 shadow' : 'bg-black/30 text-white/60'}`}>
                                    <ChipIcon size={13} /> {m.reward}
                                </button>
                            )}
                        </div>
                    );
                })}
            </div>
        </motion.div>
    );
}
