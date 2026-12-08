import React, { useCallback, useContext, useEffect, useState } from 'react';
import { AppContext, backendUrl } from '../context/AppContext';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Trophy, Coins, Users, GraduationCap, RefreshCw, CloudSun } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

import PortraitAvatar from '../components/Avatar';
import AmbientBackdrop from '../components/AmbientBackdrop';
// ── helpers ─────────────────────────────────────────────────────
// The free server sleeps; the first request can take ~50s. Try once, then once more.
async function lbFetch(url) {
    const attempt = async (ms) => {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), ms);
        try {
            const res = await fetch(url, { signal: ctrl.signal });
            const body = await res.json().catch(() => null);
            if (!res.ok) { const e = new Error(body?.error || `Error ${res.status}`); e.status = res.status; throw e; }
            return body;
        } finally { clearTimeout(timer); }
    };
    try { return await attempt(25000); } catch (e) {
        if (e.status && e.status < 500) throw e;
        await new Promise(r => setTimeout(r, 1500));
        return attempt(55000);
    }
}

const fmt = (n) => Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });
const hashHue = (s) => { let h = 0; for (const ch of String(s || '')) h = (h * 31 + ch.codePointAt(0)) % 360; return h; };
const face = (p) => (p?.avatar && !/^a\d+$/.test(p.avatar) && [...p.avatar].length <= 2 ? p.avatar : String(p?.name || '?').trim().charAt(0).toUpperCase() || '?');

const MEDALS = [
    { hi: '#fff7cc', mid: '#f7c948', lo: '#a86b12', ink: '#6b3f00', r1: '#e11d48', r2: '#9f1239', glow: 'rgba(250,204,21,0.55)', ring: 'from-yellow-200 via-amber-400 to-yellow-700', block: 'from-amber-300/45 via-amber-500/25 to-amber-900/10', label: 'text-amber-200' },
    { hi: '#ffffff', mid: '#d5dce6', lo: '#6b7a90', ink: '#334155', r1: '#3b82f6', r2: '#1e40af', glow: 'rgba(203,213,225,0.45)', ring: 'from-white via-slate-300 to-slate-500', block: 'from-slate-200/35 via-slate-400/20 to-slate-700/10', label: 'text-slate-200' },
    { hi: '#ffe4c7', mid: '#d88a4b', lo: '#7c3f14', ink: '#4a2207', r1: '#22c55e', r2: '#15803d', glow: 'rgba(217,138,75,0.5)', ring: 'from-orange-200 via-orange-400 to-amber-800', block: 'from-orange-300/35 via-orange-500/20 to-orange-900/10', label: 'text-orange-200' },
];

function LbMedal({ place, size = 30 }) {
    const m = MEDALS[place - 1];
    const id = `lbMedalGrad${place}`;
    return (
        <svg viewBox="0 0 40 50" width={size} height={size * 1.25} aria-hidden="true" style={{ filter: 'drop-shadow(0 3px 4px rgba(0,0,0,0.45))' }}>
            <defs>
                <radialGradient id={id} cx="35%" cy="30%" r="80%">
                    <stop offset="0%" stopColor={m.hi} /><stop offset="45%" stopColor={m.mid} /><stop offset="100%" stopColor={m.lo} />
                </radialGradient>
            </defs>
            <path d="M7 0h8l9 19h-8z" fill={m.r1} />
            <path d="M33 0h-8l-9 19h8z" fill={m.r2} />
            <circle cx="20" cy="33" r="16" fill={m.lo} />
            <circle cx="20" cy="32" r="15" fill={`url(#${id})`} />
            <circle cx="20" cy="32" r="11" fill="none" stroke={m.lo} strokeOpacity="0.55" strokeWidth="1.2" />
            <ellipse cx="14" cy="25" rx="6" ry="2.8" fill="#fff" opacity="0.6" transform="rotate(-32 14 25)" />
            <text x="20" y="37.5" textAnchor="middle" fontSize="14" fontWeight="900" fill={m.ink} fontFamily="Outfit, sans-serif">{place}</text>
        </svg>
    );
}

function LbCrown() {
    return (
        <svg viewBox="0 0 48 30" width="40" height="25" aria-hidden="true" style={{ filter: 'drop-shadow(0 3px 5px rgba(250,204,21,0.45))' }}>
            <defs>
                <linearGradient id="lbCrownGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#fff3b0" /><stop offset="55%" stopColor="#f5b819" /><stop offset="100%" stopColor="#b26b05" />
                </linearGradient>
            </defs>
            <path d="M4 26 L2 7 L14 16 L24 2 L34 16 L46 7 L44 26 Z" fill="url(#lbCrownGrad)" stroke="#8a4f03" strokeWidth="1.2" strokeLinejoin="round" />
            <path d="M8 12 L14 17 L24 5" fill="none" stroke="#fff" strokeOpacity="0.6" strokeWidth="1.4" strokeLinecap="round" />
            <circle cx="24" cy="19" r="3" fill="#ef4444" stroke="#7f1d1d" strokeWidth="0.8" />
            <circle cx="13" cy="21" r="2" fill="#38bdf8" /><circle cx="35" cy="21" r="2" fill="#38bdf8" />
        </svg>
    );
}

// Initials for a college crest: "SRM University AP" → SRM, "Andhra University" → AU.
const STOP_WORDS = new Set(['of', 'the', 'and', '&', 'for', 'in', 'at']);
function collegeInitials(name) {
    const parts = String(name || '').trim().split(/[\s\-–,.()]+/).filter(Boolean);
    if (parts[0] && /^[A-Z]{2,5}$/.test(parts[0])) return parts[0];
    const words = parts.filter(w => !STOP_WORDS.has(w.toLowerCase()) && /^[A-Za-z]/.test(w));
    return words.slice(0, 3).map(w => w[0].toUpperCase()).join('') || '?';
}

// Shield-shaped college badge (also used on the Profile screen).
export function CollegeCrest({ name, size = 44, place = 0 }) {
    const hue = hashHue(String(name || '').toLowerCase());
    const id = `lbCrestGrad${hue}`;
    const text = collegeInitials(name);
    const fs = text.length >= 5 ? 9 : text.length === 4 ? 10.5 : text.length === 3 ? 12.5 : 15;
    const rim = place >= 1 && place <= 3 ? MEDALS[place - 1].mid : 'rgba(255,255,255,0.55)';
    return (
        <svg viewBox="0 0 40 46" width={size} height={size * 1.15} aria-hidden="true" style={{ filter: 'drop-shadow(0 4px 6px rgba(0,0,0,0.45))', flexShrink: 0 }}>
            <defs>
                <linearGradient id={id} x1="0" y1="0" x2="0.4" y2="1">
                    <stop offset="0%" stopColor={`hsl(${hue} 75% 62%)`} /><stop offset="100%" stopColor={`hsl(${hue} 70% 24%)`} />
                </linearGradient>
            </defs>
            <path d="M20 1.5 L37.5 7.5 V22 C37.5 33 29.5 40.5 20 44.5 C10.5 40.5 2.5 33 2.5 22 V7.5 Z" fill={`url(#${id})`} stroke={rim} strokeWidth="2" strokeLinejoin="round" />
            <path d="M20 5 L34 10 V16 C26 13 14 13 6 16 V10 Z" fill="#fff" opacity="0.22" />
            <path d="M8 34 Q20 40 32 34" fill="none" stroke="#000" strokeOpacity="0.18" strokeWidth="2" />
            <text x="20" y={25 + fs * 0.35} textAnchor="middle" fontSize={fs} fontWeight="900" fill="#fff" fontFamily="Outfit, sans-serif" letterSpacing="0.3" style={{ paintOrder: 'stroke' }} stroke="rgba(0,0,0,0.25)" strokeWidth="0.8">{text}</text>
        </svg>
    );
}

function LbAvatar({ p, size = 44, ring = 'from-violet-400 to-sky-400' }) {
    const hue = hashHue(p?.id || p?.name);
    const f = face(p);
    if (/^a\d+$/.test(p?.avatar || '')) {
        return (
            <span className={`relative shrink-0 rounded-full p-[2.5px] bg-gradient-to-br ${ring}`} style={{ width: size, height: size }}>
                <PortraitAvatar id={p.avatar} size={size - 5} />
            </span>
        );
    }
    return (
        <span className={`relative shrink-0 rounded-full p-[2.5px] bg-gradient-to-br ${ring}`} style={{ width: size, height: size }}>
            <span className="w-full h-full rounded-full grid place-items-center overflow-hidden relative"
                style={{ background: `radial-gradient(circle at 35% 30%, hsl(${hue} 70% 42%), hsl(${hue} 65% 16%))`, fontSize: size * (f.length > 1 || /\p{Extended_Pictographic}/u.test(f) ? 0.5 : 0.42) }}>
                <span className="absolute left-[18%] top-[10%] w-[45%] h-[28%] rounded-full bg-white/20 blur-[1px]" />
                <span className="relative font-display font-extrabold text-white leading-none">{f}</span>
            </span>
        </span>
    );
}

function LbSkeleton({ slow }) {
    return (
        <div className="px-4">
            <div className="flex items-end justify-center gap-3 h-[210px] pb-2">
                {[150, 190, 135].map((h, i) => (
                    <div key={i} className="lb-shimmer flex-1 max-w-[110px] rounded-t-3xl rounded-b-xl" style={{ height: h }} />
                ))}
            </div>
            <div className="space-y-2.5 mt-3">
                {[0, 1, 2, 3, 4].map(i => <div key={i} className="lb-shimmer h-[62px] rounded-2xl" style={{ opacity: 1 - i * 0.15 }} />)}
            </div>
            {slow && (
                <p className="mt-5 text-center text-[13px] text-violet-200/80 flex items-center justify-center gap-2">
                    <CloudSun size={16} className="text-amber-300" /> Waking the server… this can take up to a minute.
                </p>
            )}
        </div>
    );
}

function LbError({ onRetry }) {
    return (
        <div className="mx-4 mt-6 rounded-3xl border border-white/10 bg-white/5 p-6 text-center">
            <div className="mx-auto mb-3 w-14 h-14 rounded-2xl grid place-items-center bg-rose-500/15 text-rose-300"><RefreshCw size={26} /></div>
            <div className="font-display font-extrabold text-lg">Couldn't load rankings</div>
            <p className="text-sm text-white/60 mt-1">Check your internet and try again.</p>
            <button onClick={onRetry} className="mt-4 px-6 py-2.5 rounded-xl font-bold bg-gradient-to-b from-violet-400 to-violet-600 shadow-[0_6px_16px_-4px_rgba(139,92,246,0.7)]">Try again</button>
        </div>
    );
}

// Last good response per URL, so switching tabs shows rankings instantly
// while a fresh copy loads in the background.
const lbCache = {};

// Loads `url` with skeleton / slow-server / error state.
function useLbData(url) {
    const [state, setState] = useState(() => ({ data: lbCache[url] || null, loading: true, slow: false, error: false }));
    const [nonce, setNonce] = useState(0);
    const [reqKey, setReqKey] = useState(`${url}|${nonce}`);
    if (reqKey !== `${url}|${nonce}`) {
        setReqKey(`${url}|${nonce}`);
        setState(s => ({ ...s, loading: true, slow: false, error: false }));
    }
    useEffect(() => {
        let alive = true;
        const slowTimer = setTimeout(() => alive && setState(s => ({ ...s, slow: true })), 3500);
        lbFetch(url)
            .then(data => {
                const list = Array.isArray(data) ? data : [];
                lbCache[url] = list;
                if (alive) setState({ data: list, loading: false, slow: false, error: false });
            })
            .catch(() => alive && setState(s => ({ ...s, loading: false, slow: false, error: true })))
            .finally(() => clearTimeout(slowTimer));
        return () => { alive = false; clearTimeout(slowTimer); };
    }, [url, nonce]);
    const reload = useCallback(() => setNonce(n => n + 1), []);
    return [state, reload];
}

// ── players ─────────────────────────────────────────────────────
function PodiumSpot({ p, place, isMe, delay }) {
    const m = MEDALS[place - 1];
    const first = place === 1;
    const blockH = first ? 96 : place === 2 ? 72 : 58;
    return (
        <motion.div className="flex-1 min-w-0 max-w-[118px] flex flex-col items-center"
            initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ delay, type: 'spring', stiffness: 220, damping: 22 }}>
            {first && (
                <motion.div className="mb-[-6px] z-10" animate={{ y: [0, -3, 0] }} transition={{ duration: 2.6, repeat: Infinity, ease: 'easeInOut' }}>
                    <LbCrown />
                </motion.div>
            )}
            <div className="relative">
                <span className="absolute inset-[-6px] rounded-full blur-md" style={{ background: m.glow }} />
                <LbAvatar p={p} size={first ? 74 : 58} ring={m.ring} />
                <span className="absolute -bottom-3 left-1/2 -translate-x-1/2"><LbMedal place={place} size={first ? 28 : 24} /></span>
            </div>
            <div className={`mt-5 w-full text-center font-display font-extrabold text-[13px] leading-tight truncate px-1 ${isMe ? 'text-violet-200' : 'text-white'}`}>
                {p.name}{isMe && <span className="ml-1 text-[10px] font-black text-violet-300">(You)</span>}
            </div>
            <div className={`text-[11px] font-bold ${m.label} flex items-center gap-1`}><Trophy size={11} /> {fmt(p.gamesWon)} wins</div>
            <div className={`mt-1.5 w-full rounded-t-2xl bg-gradient-to-b ${m.block} border-t border-x border-white/15 relative overflow-hidden ${isMe ? 'ring-2 ring-violet-400/70' : ''}`} style={{ height: blockH }}>
                <span className="absolute inset-x-2 top-1 h-3 rounded-full bg-white/15 blur-[2px]" />
                <span className="absolute inset-x-0 bottom-1 text-center font-display font-extrabold text-white/15 leading-none" style={{ fontSize: first ? 54 : 42 }}>{place}</span>
                <span className="absolute top-3 inset-x-0 text-center text-[10px] font-bold text-white/70 flex items-center justify-center gap-1"><Coins size={10} className="text-amber-300" />{fmt(p.walletBalance)}</span>
            </div>
        </motion.div>
    );
}

function PlayerRow({ p, rank, isMe, i, pinned = false }) {
    return (
        <motion.div
            initial={pinned ? { y: 40, opacity: 0 } : { opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}
            transition={{ delay: pinned ? 0.2 : Math.min(i, 12) * 0.035 }}
            className={`flex items-center gap-3 px-3 py-2.5 rounded-2xl border ${isMe
                ? 'bg-gradient-to-r from-violet-500/30 via-fuchsia-500/15 to-sky-500/20 border-violet-300/60 shadow-[0_0_22px_-6px_rgba(167,139,250,0.8)]'
                : 'bg-white/[0.05] border-white/10'}`}>
            <span className={`w-8 shrink-0 text-center font-display font-extrabold ${String(rank).length > 3 ? 'text-xs' : 'text-base'} ${isMe ? 'text-violet-100' : 'text-white/55'}`}>{rank ?? '—'}</span>
            <LbAvatar p={p} size={40} ring={isMe ? 'from-violet-300 to-fuchsia-400' : 'from-white/30 to-white/5'} />
            <div className="min-w-0 flex-1">
                <div className="font-bold text-[14px] truncate flex items-center gap-1.5">
                    <span className="truncate">{p.name}</span>
                    {isMe && <span className="shrink-0 text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded-md bg-violet-400 text-violet-950">You</span>}
                </div>
                <div className="text-[11px] text-white/50 truncate flex items-center gap-1">
                    {p.college ? <><GraduationCap size={11} className="shrink-0" /> {p.college}</> : <><Coins size={11} className="text-amber-300/80" /> {fmt(p.walletBalance)} coins</>}
                </div>
            </div>
            <div className="text-right shrink-0">
                <div className="font-display font-extrabold text-[15px] text-amber-200 flex items-center justify-end gap-1"><Trophy size={13} className="text-amber-300" />{fmt(p.gamesWon)}</div>
                {p.college && <div className="text-[10px] text-white/45 flex items-center justify-end gap-0.5"><Coins size={10} className="text-amber-300/70" />{fmt(p.walletBalance)}</div>}
            </div>
        </motion.div>
    );
}

function PlayersTab({ user }) {
    const [{ data, loading, slow, error }, reload] = useLbData(`${backendUrl}/api/leaderboard`);
    const [me, setMe] = useState(null);

    useEffect(() => {
        if (!user?.id) return;
        let alive = true;
        lbFetch(`${backendUrl}/api/me/${encodeURIComponent(user.id)}`).then(d => alive && setMe(d)).catch(() => { });
        return () => { alive = false; };
    }, [user?.id]);

    if (loading && !data) return <LbSkeleton slow={slow} />;
    if (error && !data) return <LbError onRetry={reload} />;
    const list = data || [];
    if (!list.length) {
        return (
            <div className="mx-4 mt-8 text-center">
                <div className="mx-auto w-20 h-20 rounded-3xl grid place-items-center bg-amber-400/10 border border-amber-300/20"><Trophy size={38} className="text-amber-300" /></div>
                <div className="mt-4 font-display font-extrabold text-xl">No champions yet</div>
                <p className="text-sm text-white/60 mt-1">Win a game to claim the first spot on the podium.</p>
            </div>
        );
    }
    const top3 = list.slice(0, 3);
    const rest = list.slice(3);
    const inList = user?.id && list.some(p => p.id === user.id);
    const mine = me ? { ...user, ...me } : user;
    const showPinned = user?.id && !inList;
    const order = [top3[1], top3[0], top3[2]];

    return (
        <div className={showPinned ? 'pb-28' : 'pb-8'}>
            <div className="px-3 pt-2 flex items-end justify-center gap-2">
                {order.map((p, i) => {
                    if (!p) return <div key={i} className="flex-1 max-w-[118px]" />;
                    const place = list.indexOf(p) + 1;
                    return <PodiumSpot key={p.id} p={p} place={place} isMe={p.id === user?.id} delay={place === 1 ? 0.05 : 0.15 + place * 0.05} />;
                })}
            </div>
            <div className="mx-3 h-3 rounded-b-2xl bg-gradient-to-b from-white/15 to-transparent" />

            <div className="px-4 mt-3 space-y-2">
                {rest.map((p, i) => <PlayerRow key={p.id} p={p} rank={i + 4} isMe={p.id === user?.id} i={i} />)}
            </div>

            {showPinned && (
                <div className="fixed inset-x-0 bottom-0 z-30 px-4 pt-6 pb-[max(env(safe-area-inset-bottom),12px)] bg-gradient-to-t from-[#0b0a22] via-[#0b0a22]/95 to-transparent">
                    <div className="max-w-lg mx-auto">
                        <div className="text-[10px] font-black uppercase tracking-[0.2em] text-violet-300/80 mb-1.5 px-1">Your rank</div>
                        <PlayerRow p={mine} rank={me?.rank ? `#${me.rank}` : '—'} isMe pinned i={0} />
                    </div>
                </div>
            )}
        </div>
    );
}

// ── colleges ────────────────────────────────────────────────────
function CollegesTab({ user, onPick }) {
    const [{ data, slow, error }, reload] = useLbData(`${backendUrl}/api/leaderboard/colleges`);
    if (!data && !error) return <LbSkeleton slow={slow} />;
    if (error && !data) return <LbError onRetry={reload} />;
    const list = data || [];
    const myCollege = String(user?.college || '').toLowerCase();

    return (
        <div className="px-4 pb-10 pt-1 space-y-2.5">
            {!user?.college && (
                <button onClick={onPick} className="w-full flex items-center gap-3 px-4 py-3 rounded-2xl text-left bg-gradient-to-r from-sky-500/20 to-violet-500/20 border border-sky-300/30">
                    <span className="w-10 h-10 rounded-xl grid place-items-center bg-sky-400/20 text-sky-200"><GraduationCap size={22} /></span>
                    <span className="flex-1 min-w-0">
                        <span className="block font-bold text-sm">Represent your college</span>
                        <span className="block text-[12px] text-white/60">Pick it in your profile — every win counts for your team.</span>
                    </span>
                </button>
            )}
            {!list.length ? (
                <div className="text-center pt-8">
                    <div className="mx-auto w-20 h-20 rounded-3xl grid place-items-center bg-sky-400/10 border border-sky-300/20"><GraduationCap size={38} className="text-sky-300" /></div>
                    <div className="mt-4 font-display font-extrabold text-xl">No colleges ranked yet</div>
                    <p className="text-sm text-white/60 mt-1">Be the first to put your college on the board.</p>
                </div>
            ) : list.map((c, i) => {
                const place = i + 1;
                const mine = myCollege && c.college.toLowerCase() === myCollege;
                return (
                    <motion.div key={c.college}
                        initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 12) * 0.04 }}
                        className={`relative flex items-center gap-3 pl-2.5 pr-3 py-3 rounded-2xl border overflow-hidden ${mine
                            ? 'bg-gradient-to-r from-violet-500/30 via-fuchsia-500/15 to-sky-500/20 border-violet-300/60 shadow-[0_0_22px_-6px_rgba(167,139,250,0.8)]'
                            : place <= 3 ? 'bg-gradient-to-r from-white/[0.09] to-white/[0.03] border-white/15' : 'bg-white/[0.05] border-white/10'}`}>
                        {place <= 3 && <span className="absolute left-0 top-0 bottom-0 w-1" style={{ background: MEDALS[place - 1].mid }} />}
                        <span className="w-7 shrink-0 grid place-items-center">
                            {place <= 3 ? <LbMedal place={place} size={22} /> : <span className="font-display font-extrabold text-white/55">{place}</span>}
                        </span>
                        <CollegeCrest name={c.college} size={40} place={place} />
                        <div className="min-w-0 flex-1">
                            <div className="font-bold text-[14px] leading-tight line-clamp-2 break-words">
                                {c.college}{mine && <span className="ml-1.5 align-middle text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded-md bg-violet-400 text-violet-950">Yours</span>}
                            </div>
                            <div className="mt-0.5 text-[11px] text-white/55 flex items-center gap-2 min-w-0">
                                <span className="flex items-center gap-1 shrink-0"><Users size={11} /> {fmt(c.players)}</span>
                                {c.topPlayer && <span className="truncate">★ {c.topPlayer}</span>}
                            </div>
                        </div>
                        <div className="text-right shrink-0">
                            <div className="font-display font-extrabold text-[16px] text-amber-200 flex items-center justify-end gap-1"><Trophy size={14} className="text-amber-300" />{fmt(c.wins)}</div>
                            <div className="text-[9px] font-bold uppercase tracking-wider text-white/40">wins</div>
                        </div>
                    </motion.div>
                );
            })}
        </div>
    );
}

// ── page ────────────────────────────────────────────────────────
const TABS = [{ key: 'players', label: 'Players', Icon: Trophy }, { key: 'colleges', label: 'Colleges', Icon: GraduationCap }];

export default function Leaderboard() {
    const { user } = useContext(AppContext);
    const navigate = useNavigate();
    const [tab, setTab] = useState('players');
    const pick = (k) => setTab(k);

    return (
        <div className="relative min-h-screen text-white bg-[radial-gradient(ellipse_at_top,#3b2a7a_0%,#1a1442_48%,#0b0a22_100%)]">
            <AmbientBackdrop transparent />
            <style>{`
                .lb-shimmer { background: linear-gradient(100deg, rgba(255,255,255,0.05) 20%, rgba(255,255,255,0.13) 40%, rgba(255,255,255,0.05) 60%); background-size: 220% 100%; animation: lbShimmer 1.4s ease-in-out infinite; }
                @keyframes lbShimmer { from { background-position: 120% 0; } to { background-position: -100% 0; } }
                .lb-rays { background: conic-gradient(from 0deg at 50% 50%, transparent 0deg, rgba(250,204,21,0.10) 12deg, transparent 24deg, transparent 45deg, rgba(250,204,21,0.08) 57deg, transparent 69deg, transparent 90deg, rgba(250,204,21,0.10) 102deg, transparent 114deg, transparent 135deg, rgba(250,204,21,0.08) 147deg, transparent 159deg, transparent 180deg, rgba(250,204,21,0.10) 192deg, transparent 204deg, transparent 225deg, rgba(250,204,21,0.08) 237deg, transparent 249deg, transparent 270deg, rgba(250,204,21,0.10) 282deg, transparent 294deg, transparent 315deg, rgba(250,204,21,0.08) 327deg, transparent 339deg); animation: lbSpin 60s linear infinite; }
                @keyframes lbSpin { to { transform: rotate(360deg); } }
            `}</style>
            <div className="pointer-events-none fixed inset-0 overflow-hidden">
                <div className="absolute left-1/2 top-[40px] -ml-[310px] w-[620px] h-[620px] rounded-full lb-rays opacity-70" />
            </div>

            <header className="sticky top-0 z-20 px-4 pt-[max(env(safe-area-inset-top),10px)] pb-3 bg-[#1a1442]/[0.97] border-b border-white/5">
                <div className="max-w-lg mx-auto flex items-center gap-3">
                    <button onClick={() => navigate('/')} aria-label="Back" className="p-2.5 rounded-xl bg-white/10 border border-white/15"><ArrowLeft size={20} /></button>
                    <div className="min-w-0">
                        <h1 className="font-display font-extrabold text-xl leading-tight">Leaderboard</h1>
                        <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-amber-300/80">All-time champions</div>
                    </div>
                    <div className="ml-auto w-10 h-10 rounded-xl grid place-items-center bg-gradient-to-b from-amber-300 to-amber-600 shadow-[0_4px_14px_-2px_rgba(245,158,11,0.6)]"><Trophy size={20} className="text-amber-950" /></div>
                </div>
                <div className="max-w-lg mx-auto mt-3 grid grid-cols-2 p-1 rounded-2xl bg-black/30 border border-white/10">
                    {TABS.map(({ key, label, Icon }) => (
                        <button key={key} onClick={() => pick(key)} className={`relative py-2 rounded-xl text-sm font-bold flex items-center justify-center gap-1.5 transition-colors ${tab === key ? 'text-violet-950' : 'text-white/65'}`}>
                            {tab === key && <motion.span layoutId="lbTabPill" className="absolute inset-0 rounded-xl bg-gradient-to-b from-amber-200 to-amber-400 shadow-[0_4px_12px_-2px_rgba(251,191,36,0.6)]" transition={{ type: 'spring', stiffness: 400, damping: 32 }} />}
                            <span className="relative flex items-center gap-1.5"><Icon size={15} /> {label}</span>
                        </button>
                    ))}
                </div>
            </header>

            <main className="relative max-w-lg mx-auto pt-4">
                <AnimatePresence mode="wait" initial={false}>
                    <motion.div key={tab} initial={{ opacity: 0, x: tab === 'players' ? -16 : 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                        {tab === 'players'
                            ? <PlayersTab user={user} />
                            : <CollegesTab user={user} onPick={() => navigate(user ? '/profile' : '/')} />}
                    </motion.div>
                </AnimatePresence>
            </main>
        </div>
    );
}
