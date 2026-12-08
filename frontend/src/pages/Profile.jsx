import React, { useContext, useEffect, useMemo, useState } from 'react';
import { AppContext, backendUrl } from '../context/AppContext';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
    ArrowLeft, Pencil, Check, X, Trophy, Gamepad2, Coins, Target, GraduationCap, Search, ChevronRight,
    Volume2, VolumeX, Vibrate, VibrateOff, LogOut, Users, CloudSun, Crown, Shield, FileText, Trash2, Copy,
} from 'lucide-react';
import { AVATARS } from '../games';
import { fxSettings, playSound, vibrate, shake } from '../utils/audio';
import { CollegeCrest } from './Leaderboard';

import PortraitAvatar from '../components/Avatar';
import AmbientBackdrop from '../components/AmbientBackdrop';
// ── data ────────────────────────────────────────────────────────
const COLLEGES = [
    { name: 'SRM University AP', alias: 'srm ap amaravati neerukonda' },
    { name: 'VIT-AP University', alias: 'vit ap amaravati vitap' },
    { name: 'KL University', alias: 'klu klef koneru lakshmaiah vaddeswaram' },
    { name: 'IIT Hyderabad', alias: 'iith kandi' },
    { name: 'IIIT Hyderabad', alias: 'iiith gachibowli' },
    { name: 'NIT Warangal', alias: 'nitw' },
    { name: 'Andhra University', alias: 'au vizag visakhapatnam' },
    { name: 'JNTU Kakinada', alias: 'jntuk' },
    { name: 'JNTU Hyderabad', alias: 'jntuh kukatpally' },
    { name: 'JNTU Anantapur', alias: 'jntua' },
    { name: 'GITAM University', alias: 'gitam vizag hyderabad' },
    { name: "Vignan's University", alias: 'vignan vfstr guntur vadlamudi' },
    { name: 'Amrita Vishwa Vidyapeetham', alias: 'amrita amaravati coimbatore' },
    { name: 'BITS Pilani Hyderabad', alias: 'bits hyderabad bphc' },
    { name: 'Osmania University', alias: 'ou hyderabad' },
    { name: 'IIT Tirupati', alias: 'iitt' },
    { name: 'NIT Andhra Pradesh', alias: 'nitap tadepalligudem' },
    { name: 'IIIT Sri City', alias: 'iiits chittoor' },
    { name: 'University of Hyderabad', alias: 'uoh hcu central university' },
    { name: 'Sri Venkateswara University', alias: 'svu tirupati' },
    { name: 'Acharya Nagarjuna University', alias: 'anu guntur' },
    { name: 'Mahindra University', alias: 'mu ecole centrale' },
    { name: 'CBIT Hyderabad', alias: 'chaitanya bharathi' },
    { name: 'VNR VJIET', alias: 'vnr vignana jyothi' },
    { name: 'Vasavi College of Engineering', alias: 'vce hyderabad' },
    { name: 'GRIET Hyderabad', alias: 'gokaraju rangaraju' },
    { name: 'MVGR College of Engineering', alias: 'mvgr vizianagaram' },
    { name: 'VR Siddhartha Engineering College', alias: 'vrsec vijayawada' },
    { name: 'RVR & JC College of Engineering', alias: 'rvrjc guntur' },
    { name: 'GVP College of Engineering', alias: 'gayatri vidya parishad vizag' },
    { name: 'RGUKT Nuzvid', alias: 'iiit nuzvid rgukt' },
    { name: 'RGUKT Basar', alias: 'iiit basar rgukt' },
    { name: 'Anurag University', alias: 'anurag hyderabad' },
    { name: 'Malla Reddy University', alias: 'mru mrec' },
    { name: 'IIT Madras', alias: 'iitm chennai' },
    { name: 'IIT Bombay', alias: 'iitb mumbai' },
    { name: 'VIT Vellore', alias: 'vit vellore' },
    { name: 'SRM IST Chennai', alias: 'srm kattankulathur ktr' },
    { name: 'NIT Trichy', alias: 'nitt tiruchirappalli' },
    { name: 'Manipal Institute of Technology', alias: 'mit manipal mahe' },
    { name: 'Anna University', alias: 'ceg chennai' },
];

// ── helpers ─────────────────────────────────────────────────────
// The free server sleeps; the first request can take ~50s. Try once, then once more.
async function pfFetch(url, init) {
    const attempt = async (ms) => {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), ms);
        try {
            const res = await fetch(url, { ...init, signal: ctrl.signal });
            const body = await res.json().catch(() => null);
            if (!res.ok) { const e = new Error(body?.error || `Error ${res.status}`); e.status = res.status; e.suggestions = body?.suggestions; throw e; }
            return body;
        } finally { clearTimeout(timer); }
    };
    try { return await attempt(25000); } catch (e) {
        if (e.status && e.status < 500) throw e;
        await new Promise(r => setTimeout(r, 1500));
        return attempt(55000);
    }
}
const postProfile = (body) => pfFetch(`${backendUrl}/api/profile`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

const deleteAccount = (userId) => pfFetch(`${backendUrl}/api/account/delete`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId }),
});
const openExternal = (url) => { try { window.open(url, '_blank', 'noopener'); } catch { location.href = url; } };

const fmt = (n) => Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });
const face = (u) => (u?.avatar && !/^a\d+$/.test(u.avatar) && [...u.avatar].length <= 2 ? u.avatar : String(u?.name || '?').trim().charAt(0).toUpperCase() || '?');
const cleanCollege = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 40).trim();

// ── small pieces ────────────────────────────────────────────────
function PfSheet({ open, onClose, title, children }) {
    return (
        <AnimatePresence>
            {open && (
                <motion.div className="fixed inset-0 z-50 flex items-end justify-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    <div className="absolute inset-0 bg-black/65" onClick={onClose} />
                    <motion.div
                        className="relative w-full max-w-lg max-h-[86vh] flex flex-col rounded-t-[28px] bg-gradient-to-b from-[#2a1f5e] to-[#120d33] border-t border-x border-white/15 shadow-[0_-20px_50px_-10px_rgba(0,0,0,0.8)] pb-[max(env(safe-area-inset-bottom),14px)]"
                        initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={{ type: 'spring', stiffness: 320, damping: 34 }}>
                        <div className="mx-auto mt-2.5 w-11 h-1.5 rounded-full bg-white/25" />
                        <div className="flex items-center px-5 pt-3 pb-2">
                            <h3 className="font-display font-extrabold text-lg">{title}</h3>
                            <button onClick={onClose} aria-label="Close" className="ml-auto p-2 rounded-xl bg-white/10 border border-white/10"><X size={18} /></button>
                        </div>
                        {children}
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
}

function PfToggle({ on, onChange, label, sub, IconOn, IconOff }) {
    return (
        <button onClick={() => onChange(!on)} role="switch" aria-checked={on} className="w-full flex items-center gap-3 px-4 py-3 text-left">
            <span className={`w-10 h-10 rounded-xl grid place-items-center transition-colors ${on ? 'bg-violet-400/25 text-violet-200' : 'bg-white/5 text-white/40'}`}>
                {on ? <IconOn size={20} /> : <IconOff size={20} />}
            </span>
            <span className="flex-1 min-w-0">
                <span className="block font-bold text-[15px]">{label}</span>
                <span className="block text-[12px] text-white/50">{sub}</span>
            </span>
            <span className={`relative w-[52px] h-[30px] rounded-full transition-colors shadow-inner ${on ? 'bg-gradient-to-r from-violet-500 to-fuchsia-500' : 'bg-white/15'}`}>
                <motion.span className="absolute top-[3px] w-6 h-6 rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.4)]"
                    animate={{ left: on ? 25 : 3 }} transition={{ type: 'spring', stiffness: 500, damping: 32 }} />
            </span>
        </button>
    );
}

function StatTile({ Icon, label, value, tint, children, onClick, loading }) {
    const Tag = onClick ? 'button' : 'div';
    return (
        <Tag onClick={onClick} className="relative overflow-hidden rounded-2xl p-3.5 text-left bg-white/[0.06] border border-white/10">
            <span className="absolute -right-6 -top-6 w-28 h-28 rounded-full opacity-35 pointer-events-none" style={{ background: `radial-gradient(circle, ${tint}, transparent 70%)` }} />
            <span className="relative flex items-center justify-between">
                <span className="w-9 h-9 rounded-xl grid place-items-center" style={{ background: `${tint}33`, color: tint }}><Icon size={19} /></span>
                {children}
            </span>
            {loading
                ? <span className="relative block mt-3 h-7 w-16 rounded-lg pf-shimmer" />
                : <span className="relative block mt-2.5 font-display font-extrabold text-[26px] leading-none">{value}</span>}
            <span className="relative block mt-1 text-[11px] font-bold uppercase tracking-wider text-white/50">{label}</span>
        </Tag>
    );
}

function WinRing({ pct }) {
    const r = 14, c = 2 * Math.PI * r;
    return (
        <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
            <circle cx="18" cy="18" r={r} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="4" />
            <motion.circle cx="18" cy="18" r={r} fill="none" stroke="#34d399" strokeWidth="4" strokeLinecap="round"
                transform="rotate(-90 18 18)" strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - pct / 100) }} transition={{ duration: 1, ease: 'easeOut' }} />
        </svg>
    );
}

// ── page ────────────────────────────────────────────────────────
export default function Profile() {
    const { user, setUser } = useContext(AppContext);
    const navigate = useNavigate();

    const [me, setMe] = useState(null);
    const [meState, setMeState] = useState('loading'); // loading | ok | error
    const [slow, setSlow] = useState(false);
    const [nonce, setNonce] = useState(0);

    const [editingName, setEditingName] = useState(false);
    const [nameDraft, setNameDraft] = useState(user?.name || '');
    const [sheet, setSheet] = useState(null); // 'avatar' | 'college' | 'logout' | 'delete'
    const [deleting, setDeleting] = useState(false);
    const [idCopied, setIdCopied] = useState(false);
    const [query, setQuery] = useState('');
    const [otherMode, setOtherMode] = useState(false);
    const [otherDraft, setOtherDraft] = useState('');
    const [savingCollege, setSavingCollege] = useState(false);
    const [clanDraft, setClanDraft] = useState(user?.clan || '');
    const [fx, setFx] = useState({ sound: fxSettings.sound, vibration: fxSettings.vibration, shake: fxSettings.shake });
    const [toast, setToast] = useState(null);

    useEffect(() => { if (!user) navigate('/', { replace: true }); }, [user, navigate]);

    // Fresh stats from the server (wakes the free server if needed).
    useEffect(() => {
        if (!user?.id) return;
        let alive = true;
        setMeState('loading'); setSlow(false);
        const slowTimer = setTimeout(() => alive && setSlow(true), 3500);
        pfFetch(`${backendUrl}/api/me/${encodeURIComponent(user.id)}`)
            .then((d) => {
                if (!alive || !d) return;
                setMe(d); setMeState('ok');
                const profile = { ...d };
                delete profile.rank; delete profile.totalPlayers;
                setUser(prev => (prev && prev.id === profile.id ? { ...prev, ...profile, name: prev.name, avatar: prev.avatar || profile.avatar } : prev));
            })
            // 404 = brand-new player the server hasn't seen yet: local stats are right.
            .catch((e) => alive && setMeState(e?.status === 404 ? 'ok' : 'error'))
            .finally(() => clearTimeout(slowTimer));
        return () => { alive = false; clearTimeout(slowTimer); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user?.id, nonce]);

    useEffect(() => {
        if (!toast) return;
        const t = setTimeout(() => setToast(null), 2600);
        return () => clearTimeout(t);
    }, [toast]);

    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase();
        if (!q) return COLLEGES;
        return COLLEGES.filter(c => c.name.toLowerCase().includes(q) || c.alias.includes(q));
    }, [query]);

    if (!user) return null;

    const played = me?.gamesPlayed ?? user.gamesPlayed ?? 0;
    const won = me?.gamesWon ?? user.gamesWon ?? 0;
    const coins = me?.walletBalance ?? user.walletBalance ?? 0;
    const winRate = played > 0 ? Math.min(100, Math.round((won / played) * 100)) : 0;
    const statsLoading = meState === 'loading' && !me && user.gamesPlayed === undefined;
    const college = user.college || me?.college || '';

    const say = (text, tone = 'ok') => setToast({ text, tone, id: Date.now() });

    // Name / avatar: the app re-sends them on connect anyway, so a failed save still syncs later.
    const saveName = async () => {
        const n = nameDraft.replace(/\s+/g, ' ').trim().slice(0, 24);
        if (!n) { say('Name cannot be empty', 'bad'); return; }
        if (n === user.name) { setEditingName(false); return; }
        try {
            await postProfile({ userId: user.id, name: n });
            setEditingName(false);
            setUser(prev => ({ ...prev, name: n }));
            playSound('pop', { shakeScreen: false });
            say('Name updated');
        } catch (e) {
            if (e.status === 409) { playSound('error', { shakeScreen: false }); say(`${e.message}. Try ${(e.suggestions || []).slice(0, 2).join(' or ') || 'another name'}`, 'bad'); return; }
            setEditingName(false);
            say('No connection — name not changed', 'bad');
        }
    };

    const pickAvatar = async (a) => {
        setSheet(null);
        if (a === user.avatar) return;
        setUser(prev => ({ ...prev, avatar: a }));
        playSound('pop', { shakeScreen: false });
        try { await postProfile({ userId: user.id, avatar: a, name: user.name }); } catch { /* re-sent on connect */ }
    };

    const saveCollege = async (value) => {
        const c = cleanCollege(value);
        setSavingCollege(true);
        try {
            const res = await postProfile({ userId: user.id, college: c, name: user.name, avatar: user.avatar });
            setUser(prev => ({ ...prev, college: res?.user?.college || null }));
            setSheet(null); setOtherMode(false); setQuery('');
            playSound(c ? 'coin' : 'pop', { shakeScreen: false });
            say(c ? `Representing ${c}` : 'College removed');
        } catch (e) {
            playSound('error', { shakeScreen: false });
            say(e?.message && e.status ? e.message : 'Server is waking up — try again in a moment', 'bad');
        } finally { setSavingCollege(false); }
    };

    const saveClan = () => {
        const c = clanDraft.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 4);
        setClanDraft(c);
        setUser(prev => ({ ...prev, clan: c }));
        say(c ? `Clan tag set to ${c}` : 'Clan tag removed');
    };

    const toggleFx = (key, value) => {
        fxSettings.set(key, value);
        setFx(s => ({ ...s, [key]: value }));
        if (value && key === 'sound') playSound('coin', { haptic: false, shakeScreen: false });
        if (value && key === 'vibration') vibrate('medium');
        if (value && key === 'shake') shake('medium');
    };

    const confirmDelete = async () => {
        if (deleting) return;
        setDeleting(true);
        try {
            await deleteAccount(user.id);
            try { localStorage.removeItem('houseee_user'); } catch { /* ignore */ }
            setSheet(null);
            setUser(null);
            navigate('/', { replace: true });
        } catch (e) {
            setDeleting(false);
            playSound('error', { shakeScreen: false });
            say(e?.message || 'Could not delete right now - try again', 'bad');
        }
    };
    const copyId = async () => {
        try { await navigator.clipboard.writeText(user.id); setIdCopied(true); setTimeout(() => setIdCopied(false), 1800); } catch { /* ignore */ }
    };

    const logout = () => {
        try { localStorage.removeItem('houseee_user'); } catch { /* ignore */ }
        setSheet(null);
        setUser(null);
        navigate('/', { replace: true });
    };

    const openCollege = () => { setQuery(''); setOtherMode(false); setOtherDraft(college && !COLLEGES.some(c => c.name === college) ? college : ''); setSheet('college'); };

    return (
        <div className="relative min-h-screen text-white bg-[radial-gradient(ellipse_at_top,#4c2a8a_0%,#1d1450_45%,#0a0a22_100%)]">
            <AmbientBackdrop transparent />
            <style>{`
                .pf-shimmer { background: linear-gradient(100deg, rgba(255,255,255,0.06) 20%, rgba(255,255,255,0.16) 40%, rgba(255,255,255,0.06) 60%); background-size: 220% 100%; animation: pfShimmer 1.4s ease-in-out infinite; }
                @keyframes pfShimmer { from { background-position: 120% 0; } to { background-position: -100% 0; } }
                @keyframes pfOrbit { to { transform: rotate(360deg); } }
                .pf-orbit { animation: pfOrbit 9s linear infinite; }
            `}</style>

            <header className="sticky top-0 z-20 px-4 pt-[max(env(safe-area-inset-top),10px)] pb-3 bg-[#1d1450]/[0.97] border-b border-white/5">
                <div className="max-w-lg mx-auto flex items-center gap-3">
                    <button onClick={() => navigate('/')} aria-label="Back" className="p-2.5 rounded-xl bg-white/10 border border-white/15"><ArrowLeft size={20} /></button>
                    <div className="min-w-0">
                        <h1 className="font-display font-extrabold text-xl leading-tight">Profile</h1>
                        <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-violet-300/80">Player card</div>
                    </div>
                    {meState === 'loading' && slow && (
                        <span className="ml-auto flex items-center gap-1.5 text-[11px] text-amber-200/90"><CloudSun size={15} className="text-amber-300" /> Waking server…</span>
                    )}
                </div>
            </header>

            <main className="max-w-lg mx-auto px-4 pt-4 pb-[max(env(safe-area-inset-bottom),24px)] space-y-4">
                {/* Player card */}
                <motion.section initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}
                    className="relative overflow-hidden rounded-[28px] p-[1.5px] bg-gradient-to-br from-violet-300/70 via-fuchsia-400/30 to-sky-400/60 shadow-[0_24px_50px_-20px_rgba(0,0,0,0.9)]">
                    <div className="relative rounded-[27px] px-5 pt-6 pb-5 bg-gradient-to-b from-[#3a2580] via-[#24185c] to-[#160f3d] overflow-hidden">
                        <span className="absolute -top-16 -left-10 w-48 h-48 rounded-full bg-fuchsia-500/25 blur-3xl" />
                        <span className="absolute -bottom-20 -right-10 w-52 h-52 rounded-full bg-sky-500/20 blur-3xl" />
                        {me?.rank && (
                            <button onClick={() => navigate('/leaderboard')} className="absolute right-3.5 top-3.5 z-10 flex items-center gap-1 pl-2 pr-2.5 py-1 rounded-full bg-amber-300/15 border border-amber-300/40 text-amber-200 text-[12px] font-black">
                                <Crown size={13} /> #{fmt(me.rank)}
                            </button>
                        )}

                        <div className="relative flex flex-col items-center text-center">
                            <button onClick={() => setSheet('avatar')} aria-label="Change avatar" className="relative w-[112px] h-[112px]">
                                <span className="absolute inset-0 rounded-full pf-orbit" style={{ background: 'conic-gradient(from 0deg, #a78bfa, #f472b6, #38bdf8, #34d399, #a78bfa)' }} />
                                <span className="absolute inset-[4px] rounded-full bg-[#1a1145]" />
                                <span className="absolute inset-[8px] rounded-full grid place-items-center overflow-hidden"
                                    style={{ background: 'radial-gradient(circle at 35% 28%, #7c5cff, #2a1873 70%)' }}>
                                    <span className="absolute left-[16%] top-[9%] w-[48%] h-[26%] rounded-full bg-white/25 blur-[2px]" />
                                    {/^a\d+$/.test(user?.avatar || '') ? <PortraitAvatar id={user.avatar} size={96} /> : <span className="relative text-[50px] leading-none font-display font-extrabold">{face(user)}</span>}
                                </span>
                                <span className="absolute right-0 bottom-1 w-9 h-9 rounded-full grid place-items-center bg-gradient-to-b from-amber-200 to-amber-500 text-amber-950 border-[3px] border-[#24185c] shadow-lg"><Pencil size={15} /></span>
                            </button>

                            <div className="mt-3 w-full flex justify-center">
                                {editingName ? (
                                    <div className="flex items-center gap-2 w-full max-w-[280px]">
                                        <input value={nameDraft} autoFocus maxLength={24}
                                            onChange={(e) => setNameDraft(e.target.value)}
                                            onKeyDown={(e) => { if (e.key === 'Enter') saveName(); if (e.key === 'Escape') setEditingName(false); }}
                                            className="flex-1 min-w-0 bg-black/30 border border-violet-300/50 rounded-xl px-3 py-2 text-center font-display font-extrabold text-lg outline-none focus:border-violet-200" />
                                        <button onClick={saveName} aria-label="Save name" className="p-2.5 rounded-xl bg-emerald-500 text-emerald-950"><Check size={18} /></button>
                                        <button onClick={() => setEditingName(false)} aria-label="Cancel" className="p-2.5 rounded-xl bg-white/10"><X size={18} /></button>
                                    </div>
                                ) : (
                                    <button onClick={() => { setNameDraft(user.name); setEditingName(true); }} className="flex items-center gap-2 max-w-full">
                                        <span className="font-display font-extrabold text-2xl truncate">{user.name}</span>
                                        <Pencil size={15} className="shrink-0 text-white/50" />
                                    </button>
                                )}
                            </div>
                            <div className="mt-0.5 font-mono text-[11px] text-white/40 truncate max-w-full">ID {user.id}</div>

                            <button onClick={openCollege} className="mt-3 max-w-full flex items-center gap-2 pl-1.5 pr-3 py-1.5 rounded-full bg-white/10 border border-white/15">
                                {college ? <CollegeCrest name={college} size={22} /> : <span className="w-6 h-6 rounded-full grid place-items-center bg-sky-400/25 text-sky-200"><GraduationCap size={14} /></span>}
                                <span className={`text-[13px] font-bold truncate ${college ? 'text-white' : 'text-sky-200'}`}>{college || 'Add your college'}</span>
                            </button>
                        </div>
                    </div>
                </motion.section>

                {meState === 'error' && (
                    <div className="flex items-center gap-3 rounded-2xl px-4 py-2.5 bg-amber-400/10 border border-amber-300/25 text-[12px] text-amber-100">
                        <CloudSun size={16} className="shrink-0 text-amber-300" />
                        <span className="flex-1">Couldn't reach the server — showing your saved stats.</span>
                        <button onClick={() => setNonce(n => n + 1)} className="font-bold text-amber-200 underline underline-offset-2">Retry</button>
                    </div>
                )}

                {/* Stats */}
                <section className="grid grid-cols-2 gap-3">
                    <StatTile Icon={Gamepad2} label="Games played" value={fmt(played)} tint="#60a5fa" loading={statsLoading} />
                    <StatTile Icon={Trophy} label="Wins" value={fmt(won)} tint="#fbbf24" loading={statsLoading} />
                    <StatTile Icon={Target} label="Win rate" value={`${winRate}%`} tint="#34d399" loading={statsLoading}>
                        <WinRing pct={winRate} />
                    </StatTile>
                    <StatTile Icon={Coins} label="Coins" value={fmt(coins)} tint="#f59e0b" loading={statsLoading} onClick={() => navigate('/ledger')}>
                        <ChevronRight size={16} className="text-white/40" />
                    </StatTile>
                </section>

                {/* College */}
                <section className="rounded-3xl bg-white/[0.06] border border-white/10 overflow-hidden">
                    <div className="px-4 pt-3.5 pb-1 text-[11px] font-black uppercase tracking-[0.18em] text-white/45">College rankings</div>
                    <button onClick={openCollege} className="w-full flex items-center gap-3 px-4 py-3 text-left">
                        {college ? <CollegeCrest name={college} size={40} /> : <span className="w-10 h-11 rounded-xl grid place-items-center bg-sky-400/15 text-sky-200"><GraduationCap size={22} /></span>}
                        <span className="flex-1 min-w-0">
                            <span className="block font-bold text-[15px] truncate">{college || 'Pick your college'}</span>
                            <span className="block text-[12px] text-white/50">{college ? 'Your wins count for your college' : 'Compete for your campus on the leaderboard'}</span>
                        </span>
                        <span className="shrink-0 text-[12px] font-bold text-violet-200 px-2.5 py-1 rounded-lg bg-violet-400/15">{college ? 'Change' : 'Pick'}</span>
                    </button>
                    <button onClick={() => navigate('/leaderboard')} className="w-full flex items-center gap-2 px-4 py-2.5 border-t border-white/5 text-[13px] text-white/70">
                        <Trophy size={15} className="text-amber-300" /> See college leaderboard <ChevronRight size={15} className="ml-auto text-white/40" />
                    </button>
                </section>

                {/* Settings */}
                <section className="rounded-3xl bg-white/[0.06] border border-white/10 overflow-hidden divide-y divide-white/5">
                    <div className="px-4 pt-3.5 pb-1 text-[11px] font-black uppercase tracking-[0.18em] text-white/45 border-0">Game feel</div>
                    <PfToggle on={fx.sound} onChange={(v) => toggleFx('sound', v)} label="Sound effects" sub="Taps, wins and game sounds" IconOn={Volume2} IconOff={VolumeX} />
                    <PfToggle on={fx.vibration} onChange={(v) => toggleFx('vibration', v)} label="Vibration" sub="Haptic buzz on taps and big moments" IconOn={Vibrate} IconOff={VibrateOff} />
                    <PfToggle on={fx.shake} onChange={(v) => toggleFx('shake', v)} label="Screen shake" sub="Gentle shake on explosions and big combos" IconOn={Vibrate} IconOff={VibrateOff} />
                    <div className="flex items-center gap-3 px-4 py-3">
                        <span className="w-10 h-10 rounded-xl grid place-items-center bg-emerald-400/15 text-emerald-200"><Users size={20} /></span>
                        <span className="flex-1 min-w-0">
                            <span className="block font-bold text-[15px]">Tambola clan tag</span>
                            <span className="block text-[12px] text-white/50">Same tag = shared Full House prize</span>
                        </span>
                        <input value={clanDraft} maxLength={4} placeholder="PRO"
                            onChange={(e) => setClanDraft(e.target.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase())}
                            onKeyDown={(e) => e.key === 'Enter' && saveClan()}
                            className="w-[68px] bg-black/30 border border-white/15 rounded-lg px-2 py-1.5 text-center font-mono font-bold tracking-widest uppercase outline-none focus:border-emerald-300" />
                        {clanDraft !== (user.clan || '') && (
                            <button onClick={saveClan} aria-label="Save clan tag" className="p-2 rounded-lg bg-emerald-500 text-emerald-950"><Check size={16} /></button>
                        )}
                    </div>
                </section>

                {/* Privacy & data (Google Play: policy link + in-app account deletion) */}
                <section className="rounded-3xl bg-white/[0.06] border border-white/10 overflow-hidden divide-y divide-white/5">
                    <div className="px-4 pt-3.5 pb-1 text-[11px] font-black uppercase tracking-[0.18em] text-white/45 border-0">Privacy &amp; data</div>
                    <button onClick={() => openExternal(`${backendUrl}/privacy`)} className="w-full flex items-center gap-3 px-4 py-3 text-left">
                        <span className="w-10 h-10 rounded-xl grid place-items-center bg-sky-400/15 text-sky-200"><FileText size={20} /></span>
                        <span className="flex-1 min-w-0">
                            <span className="block font-bold text-[15px]">Privacy policy</span>
                            <span className="block text-[12px] text-white/50">What the app stores and why</span>
                        </span>
                        <ChevronRight size={18} className="text-white/35" />
                    </button>
                    <button onClick={() => setSheet('delete')} className="w-full flex items-center gap-3 px-4 py-3 text-left">
                        <span className="w-10 h-10 rounded-xl grid place-items-center bg-rose-500/15 text-rose-200"><Trash2 size={20} /></span>
                        <span className="flex-1 min-w-0">
                            <span className="block font-bold text-[15px] text-rose-100">Delete account</span>
                            <span className="block text-[12px] text-white/50">Remove your player and all game data</span>
                        </span>
                        <ChevronRight size={18} className="text-white/35" />
                    </button>
                </section>

                <button onClick={() => setSheet('logout')} className="w-full flex items-center justify-center gap-2 py-3.5 rounded-2xl font-bold text-rose-200 bg-rose-500/10 border border-rose-400/25">
                    <LogOut size={18} /> Log out
                </button>

                <div className="pt-1 pb-2 text-center">
                    <button onClick={() => navigate('/admin')} className="inline-flex items-center gap-1 text-[11px] text-white/30 px-3 py-1.5">
                        <Shield size={11} /> Admin
                    </button>
                </div>
            </main>

            {/* Avatar picker */}
            <PfSheet open={sheet === 'avatar'} onClose={() => setSheet(null)} title="Choose your avatar">
                <div className="grid grid-cols-4 gap-3 px-5 pt-2 pb-3">
                    {AVATARS.map((a) => (
                        <button key={a} onClick={() => pickAvatar(a)}
                            className={`relative aspect-square rounded-2xl text-[34px] grid place-items-center transition-transform ${user.avatar === a
                                ? 'bg-gradient-to-b from-violet-400/50 to-violet-700/40 border-2 border-violet-200 scale-105 shadow-[0_0_18px_-2px_rgba(167,139,250,0.8)]'
                                : 'bg-white/[0.07] border border-white/10'}`}>
                            <span className="absolute left-2 top-1.5 w-1/2 h-1/4 rounded-full bg-white/10 blur-[2px]" />
                            <span className="relative"><PortraitAvatar id={a} size={62} /></span>
                            {user.avatar === a && <span className="absolute -right-1 -top-1 w-5 h-5 rounded-full grid place-items-center bg-emerald-400 text-emerald-950"><Check size={12} strokeWidth={3} /></span>}
                        </button>
                    ))}
                </div>
            </PfSheet>

            {/* College picker */}
            <PfSheet open={sheet === 'college'} onClose={() => setSheet(null)} title={otherMode ? 'Type your college' : 'Pick your college'}>
                {otherMode ? (
                    <div className="px-5 pt-2 pb-3 space-y-3">
                        <input value={otherDraft} autoFocus maxLength={40} placeholder="e.g. ABC Institute of Technology"
                            onChange={(e) => setOtherDraft(e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && cleanCollege(otherDraft) && saveCollege(otherDraft)}
                            className="w-full bg-black/30 border border-white/15 rounded-xl px-4 py-3 text-[15px] outline-none focus:border-violet-300" />
                        <div className="flex justify-between text-[11px] text-white/40 px-1"><span>Short name works best</span><span>{otherDraft.length}/40</span></div>
                        <div className="flex gap-2">
                            <button onClick={() => setOtherMode(false)} className="flex-1 py-3 rounded-xl font-bold bg-white/10">Back to list</button>
                            <button disabled={!cleanCollege(otherDraft) || savingCollege} onClick={() => saveCollege(otherDraft)}
                                className="flex-1 py-3 rounded-xl font-bold bg-gradient-to-b from-violet-400 to-violet-600 disabled:opacity-40">{savingCollege ? 'Saving…' : 'Save'}</button>
                        </div>
                    </div>
                ) : (
                    <>
                        <div className="px-5 pb-2">
                            <div className="flex items-center gap-2 bg-black/30 border border-white/15 rounded-xl px-3 focus-within:border-violet-300">
                                <Search size={17} className="text-white/45 shrink-0" />
                                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search colleges"
                                    className="flex-1 min-w-0 bg-transparent py-2.5 text-[15px] outline-none" />
                                {query && <button onClick={() => setQuery('')} aria-label="Clear search" className="p-1 text-white/50"><X size={16} /></button>}
                            </div>
                        </div>
                        <div className={`flex-1 overflow-y-auto no-scrollbar px-3 pb-2 ${savingCollege ? 'opacity-50 pointer-events-none' : ''}`}>
                            {filtered.map((c) => {
                                const sel = college === c.name;
                                return (
                                    <button key={c.name} onClick={() => saveCollege(c.name)}
                                        className={`w-full flex items-center gap-3 px-2.5 py-2 rounded-2xl text-left ${sel ? 'bg-violet-400/20 border border-violet-300/40' : 'border border-transparent'}`}>
                                        <CollegeCrest name={c.name} size={30} />
                                        <span className="flex-1 min-w-0 font-semibold text-[14px] truncate">{c.name}</span>
                                        {sel && <Check size={18} className="text-emerald-300 shrink-0" />}
                                    </button>
                                );
                            })}
                            {query.trim() && !filtered.length && (
                                <button onClick={() => { setOtherDraft(cleanCollege(query)); setOtherMode(true); }}
                                    className="w-full px-3 py-3 rounded-2xl text-left text-[14px] bg-white/5 border border-white/10">
                                    Use “<span className="font-bold">{cleanCollege(query)}</span>”
                                </button>
                            )}
                            <button onClick={() => { setOtherDraft(query.trim() ? cleanCollege(query) : otherDraft); setOtherMode(true); }}
                                className="mt-1 w-full flex items-center gap-3 px-2.5 py-2.5 rounded-2xl text-left border border-dashed border-white/20">
                                <span className="w-[30px] h-[34px] rounded-lg grid place-items-center bg-white/10"><Pencil size={14} /></span>
                                <span className="flex-1 font-semibold text-[14px]">Other – type your college</span>
                            </button>
                            {college && (
                                <button onClick={() => saveCollege('')} className="mt-1 w-full py-2.5 text-[13px] font-bold text-rose-300/90">Remove my college</button>
                            )}
                        </div>
                    </>
                )}
            </PfSheet>

            {/* Delete account confirm */}
            <PfSheet open={sheet === 'delete'} onClose={() => !deleting && setSheet(null)} title="Delete account?">
                <div className="px-5 pb-3">
                    <div className="flex items-start gap-3 rounded-2xl p-3.5 bg-rose-500/10 border border-rose-400/20">
                        <span className="w-10 h-10 shrink-0 rounded-xl grid place-items-center bg-rose-500/20 text-rose-200"><Trash2 size={20} /></span>
                        <p className="text-[13px] leading-relaxed text-white/75">
                            This permanently deletes <span className="font-bold text-white">{user.name}</span> from our server: name, picture, college, wins, coins ({fmt(coins)}) and coin history. It can't be undone.
                        </p>
                    </div>
                    <button onClick={copyId} className="mt-3 w-full flex items-center gap-2 rounded-xl px-3 py-2.5 bg-black/25 border border-white/10 text-left">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-white/45 shrink-0">Player ID</span>
                        <span className="flex-1 min-w-0 font-mono text-[12px] text-white/80 truncate">{user.id}</span>
                        {idCopied ? <Check size={15} className="text-emerald-300" /> : <Copy size={15} className="text-white/50" />}
                    </button>
                    <div className="flex gap-2 mt-4">
                        <button onClick={() => setSheet(null)} disabled={deleting} className="flex-1 py-3 rounded-xl font-bold bg-white/10">Keep it</button>
                        <button onClick={confirmDelete} disabled={deleting} className="flex-1 py-3 rounded-xl font-bold bg-gradient-to-b from-rose-400 to-rose-600 shadow-[0_6px_16px_-4px_rgba(244,63,94,0.6)] disabled:opacity-60">
                            {deleting ? 'Deleting…' : 'Delete forever'}
                        </button>
                    </div>
                </div>
            </PfSheet>

            {/* Logout confirm */}
            <PfSheet open={sheet === 'logout'} onClose={() => setSheet(null)} title="Log out?">
                <div className="px-5 pb-3">
                    <div className="flex items-start gap-3 rounded-2xl p-3.5 bg-rose-500/10 border border-rose-400/20">
                        <span className="w-10 h-10 shrink-0 rounded-xl grid place-items-center bg-rose-500/20 text-rose-200"><LogOut size={20} /></span>
                        <p className="text-[13px] leading-relaxed text-white/75">
                            This phone will forget <span className="font-bold text-white">{user.name}</span>. Your coins ({fmt(coins)}) and wins can't be brought back on this device after logging out.
                        </p>
                    </div>
                    <div className="flex gap-2 mt-4">
                        <button onClick={() => setSheet(null)} className="flex-1 py-3 rounded-xl font-bold bg-white/10">Stay</button>
                        <button onClick={logout} className="flex-1 py-3 rounded-xl font-bold bg-gradient-to-b from-rose-400 to-rose-600 shadow-[0_6px_16px_-4px_rgba(244,63,94,0.6)]">Log out</button>
                    </div>
                </div>
            </PfSheet>

            {/* Toast */}
            <AnimatePresence>
                {toast && (
                    <motion.div key={toast.id} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 20 }}
                        className="fixed inset-x-0 bottom-[max(env(safe-area-inset-bottom),20px)] z-[60] flex justify-center px-4 pointer-events-none">
                        <div className={`max-w-full px-4 py-2.5 rounded-full text-[13px] font-bold shadow-xl border truncate ${toast.tone === 'bad' ? 'bg-rose-950/95 border-rose-400/40 text-rose-100' : 'bg-emerald-950/95 border-emerald-400/40 text-emerald-100'}`}>
                            {toast.text}
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}
