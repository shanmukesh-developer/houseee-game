import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppContext, backendUrl } from '../context/AppContext';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowLeft, ArrowDownLeft, ArrowUpRight, Trophy, Ticket, Gift, Users, RefreshCw, CloudSun, Gamepad2, TrendingUp, TrendingDown } from 'lucide-react';
import AmbientBackdrop from '../components/AmbientBackdrop';

// ── helpers ─────────────────────────────────────────────────────
// The free server sleeps; the first request can take ~50s. Try once, then once more.
async function lgFetch(url) {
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

const fmt = (n) => Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });

const dayKey = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
function dayLabel(d) {
    const now = new Date();
    const yest = new Date(now); yest.setDate(now.getDate() - 1);
    if (dayKey(d) === dayKey(now)) return 'Today';
    if (dayKey(d) === dayKey(yest)) return 'Yesterday';
    return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
}

function txIcon(tx) {
    const d = String(tx.description || '');
    if (/clan/i.test(d)) return Users;
    if (/won|win|prize|reward|jaldi|house|line|corner/i.test(d)) return Trophy;
    if (/ticket|entry|bought|join/i.test(d)) return Ticket;
    if (/admin|bonus|gift|welcome|added/i.test(d)) return Gift;
    return tx.type === 'credit' ? ArrowDownLeft : ArrowUpRight;
}

// Big glossy gold coin, drawn in SVG.
function LgCoin({ size = 96 }) {
    return (
        <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden="true" style={{ filter: 'drop-shadow(0 10px 14px rgba(0,0,0,0.5)) drop-shadow(0 0 18px rgba(251,191,36,0.35))' }}>
            <defs>
                <radialGradient id="lgCoinFace" cx="38%" cy="32%" r="75%">
                    <stop offset="0%" stopColor="#fff7c2" /><stop offset="35%" stopColor="#fcd34d" /><stop offset="75%" stopColor="#e0a019" /><stop offset="100%" stopColor="#a8650b" />
                </radialGradient>
                <linearGradient id="lgCoinRim" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#fde68a" /><stop offset="100%" stopColor="#8a4f06" />
                </linearGradient>
                <linearGradient id="lgCoinStar" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#fffbe6" /><stop offset="100%" stopColor="#f59e0b" />
                </linearGradient>
            </defs>
            <circle cx="50" cy="53" r="44" fill="#7a4305" />
            <circle cx="50" cy="50" r="44" fill="url(#lgCoinRim)" />
            <circle cx="50" cy="50" r="37" fill="url(#lgCoinFace)" />
            <circle cx="50" cy="50" r="37" fill="none" stroke="#a8650b" strokeOpacity="0.5" strokeWidth="1.5" strokeDasharray="2 3" />
            <circle cx="50" cy="50" r="30" fill="none" stroke="#b7791f" strokeOpacity="0.45" strokeWidth="1.5" />
            <path d="M50 27 L56.5 42.5 L73 43.5 L60.2 54 L64.5 70 L50 61 L35.5 70 L39.8 54 L27 43.5 L43.5 42.5 Z" fill="#b7791f" opacity="0.55" transform="translate(0 1.5)" />
            <path d="M50 27 L56.5 42.5 L73 43.5 L60.2 54 L64.5 70 L50 61 L35.5 70 L39.8 54 L27 43.5 L43.5 42.5 Z" fill="url(#lgCoinStar)" stroke="#fff5cc" strokeWidth="0.8" strokeLinejoin="round" />
            <ellipse cx="36" cy="28" rx="15" ry="6.5" fill="#fff" opacity="0.5" transform="rotate(-28 36 28)" />
            <circle cx="70" cy="30" r="2" fill="#fff" opacity="0.8" />
        </svg>
    );
}

function CountUp({ value }) {
    const [shown, setShown] = useState(0);
    const from = useRef(0);
    useEffect(() => {
        const start = from.current, end = Number(value) || 0, t0 = performance.now();
        let raf;
        const step = (t) => {
            const p = Math.min(1, (t - t0) / 800);
            const eased = 1 - Math.pow(1 - p, 3);
            setShown(start + (end - start) * eased);
            if (p < 1) raf = requestAnimationFrame(step); else from.current = end;
        };
        raf = requestAnimationFrame(step);
        return () => { cancelAnimationFrame(raf); from.current = end; };
    }, [value]);
    return <>{Math.round(shown).toLocaleString('en-IN')}</>;
}

function LgSkeleton({ slow }) {
    return (
        <div className="space-y-2.5">
            <div className="lg-shimmer h-4 w-24 rounded-md" />
            {[0, 1, 2, 3, 4].map(i => <div key={i} className="lg-shimmer h-[64px] rounded-2xl" style={{ opacity: 1 - i * 0.15 }} />)}
            {slow && (
                <p className="pt-3 text-center text-[13px] text-sky-100/80 flex items-center justify-center gap-2">
                    <CloudSun size={16} className="text-amber-300" /> Waking the server… this can take up to a minute.
                </p>
            )}
        </div>
    );
}

// ── page ────────────────────────────────────────────────────────
export default function Ledger() {
    const { user, setUser } = useContext(AppContext);
    const navigate = useNavigate();
    const [txs, setTxs] = useState(null);
    const [status, setStatus] = useState('loading'); // loading | ok | error
    const [slow, setSlow] = useState(false);
    const [nonce, setNonce] = useState(0);

    useEffect(() => { if (!user) navigate('/', { replace: true }); }, [user, navigate]);

    useEffect(() => {
        if (!user?.id) return;
        let alive = true;
        setStatus('loading'); setSlow(false);
        const slowTimer = setTimeout(() => alive && setSlow(true), 3500);
        const id = encodeURIComponent(user.id);
        lgFetch(`${backendUrl}/api/ledger/${id}`)
            .then((d) => { if (alive) { setTxs(Array.isArray(d) ? d : []); setStatus('ok'); } })
            .catch(() => alive && setStatus('error'))
            .finally(() => clearTimeout(slowTimer));
        // Freshest balance too (the socket also keeps it live).
        lgFetch(`${backendUrl}/api/me/${id}`)
            .then((d) => alive && d && typeof d.walletBalance === 'number' && setUser(prev => (prev && prev.id === d.id ? { ...prev, walletBalance: d.walletBalance } : prev)))
            .catch(() => { });
        return () => { alive = false; clearTimeout(slowTimer); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user?.id, nonce]);

    const { groups, earned, spent } = useMemo(() => {
        const list = [...(txs || [])].sort((a, b) => new Date(b.date) - new Date(a.date));
        const out = [];
        let earnedSum = 0, spentSum = 0;
        list.forEach((tx) => {
            const amt = Number(tx.amount) || 0;
            if (tx.type === 'credit') earnedSum += amt; else spentSum += amt;
            const d = new Date(tx.date);
            const k = Number.isNaN(d.getTime()) ? 'unknown' : dayKey(d);
            let g = out[out.length - 1];
            if (!g || g.key !== k) { g = { key: k, label: k === 'unknown' ? 'Earlier' : dayLabel(d), items: [], net: 0 }; out.push(g); }
            g.items.push(tx);
            g.net += tx.type === 'credit' ? amt : -amt;
        });
        return { groups: out, earned: earnedSum, spent: spentSum };
    }, [txs]);

    if (!user) return null;
    const balance = Number(user.walletBalance) || 0;

    return (
        <div className="relative min-h-screen text-white bg-[radial-gradient(ellipse_at_top,#1f4a5c_0%,#0e2236_45%,#070d1a_100%)]">
            <AmbientBackdrop transparent />
            <style>{`
                .lg-shimmer { background: linear-gradient(100deg, rgba(255,255,255,0.05) 20%, rgba(255,255,255,0.13) 40%, rgba(255,255,255,0.05) 60%); background-size: 220% 100%; animation: lgShimmer 1.4s ease-in-out infinite; }
                @keyframes lgShimmer { from { background-position: 120% 0; } to { background-position: -100% 0; } }
                @keyframes lgFloat { 0%,100% { transform: translateY(0) rotate(-6deg); } 50% { transform: translateY(-6px) rotate(4deg); } }
                .lg-float { animation: lgFloat 4.5s ease-in-out infinite; }
                @keyframes lgSheen { 0% { transform: translateX(-120%) skewX(-20deg); } 60%,100% { transform: translateX(260%) skewX(-20deg); } }
                .lg-sheen { animation: lgSheen 5s ease-in-out infinite; }
            `}</style>

            <header className="sticky top-0 z-20 px-4 pt-[max(env(safe-area-inset-top),10px)] pb-3 bg-[#0e2236]/[0.97] border-b border-white/5">
                <div className="max-w-lg mx-auto flex items-center gap-3">
                    <button onClick={() => navigate('/')} aria-label="Back" className="p-2.5 rounded-xl bg-white/10 border border-white/15"><ArrowLeft size={20} /></button>
                    <div className="min-w-0">
                        <h1 className="font-display font-extrabold text-xl leading-tight">Wallet</h1>
                        <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-amber-300/80">Coins &amp; history</div>
                    </div>
                </div>
            </header>

            <main className="max-w-lg mx-auto px-4 pt-4 pb-[max(env(safe-area-inset-bottom),24px)]">
                {/* Balance hero */}
                <motion.section initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}
                    className="relative rounded-[28px] p-[1.5px] bg-gradient-to-br from-amber-200 via-amber-500/60 to-amber-800/60 shadow-[0_24px_50px_-18px_rgba(0,0,0,0.9)]">
                    <div className="relative overflow-hidden rounded-[27px] px-5 pt-5 pb-4 bg-gradient-to-br from-[#5a3a0c] via-[#3a2408] to-[#1d1206]">
                        <span className="absolute -top-20 -right-16 w-64 h-64 rounded-full pointer-events-none" style={{ background: 'radial-gradient(circle, rgba(251,191,36,0.28), transparent 70%)' }} />
                        <span className="absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/10 to-transparent lg-sheen" />
                        <div className="relative flex items-center gap-3">
                            <div className="min-w-0 flex-1">
                                <div className="text-[11px] font-black uppercase tracking-[0.2em] text-amber-200/70">Coin balance</div>
                                <div className="mt-1 font-display font-extrabold leading-none text-[44px] bg-clip-text text-transparent bg-gradient-to-b from-[#fff8d6] via-[#fcd34d] to-[#d48a0b] truncate">
                                    <CountUp value={balance} />
                                </div>
                                <div className="mt-1.5 text-[12px] text-amber-100/60 truncate">{user.name}</div>
                            </div>
                            <div className="lg-float shrink-0"><LgCoin size={92} /></div>
                        </div>
                        <div className="relative mt-4 grid grid-cols-2 gap-2">
                            <div className="rounded-2xl px-3 py-2.5 bg-black/25 border border-white/10">
                                <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-emerald-300/80"><TrendingUp size={13} /> Earned</div>
                                <div className="mt-0.5 font-display font-extrabold text-lg text-emerald-300 truncate">+{fmt(earned)}</div>
                            </div>
                            <div className="rounded-2xl px-3 py-2.5 bg-black/25 border border-white/10">
                                <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-rose-300/80"><TrendingDown size={13} /> Spent</div>
                                <div className="mt-0.5 font-display font-extrabold text-lg text-rose-300 truncate">−{fmt(spent)}</div>
                            </div>
                        </div>
                    </div>
                </motion.section>

                {/* History */}
                <div className="mt-6 mb-2 flex items-center px-1">
                    <h2 className="font-display font-extrabold text-lg">History</h2>
                    {txs && txs.length > 0 && <span className="ml-2 text-[12px] text-white/40">{txs.length} entries</span>}
                </div>

                {status === 'loading' && !txs && <LgSkeleton slow={slow} />}

                {status === 'error' && !txs && (
                    <div className="rounded-3xl border border-white/10 bg-white/5 p-6 text-center">
                        <div className="mx-auto mb-3 w-14 h-14 rounded-2xl grid place-items-center bg-rose-500/15 text-rose-300"><RefreshCw size={26} /></div>
                        <div className="font-display font-extrabold text-lg">Couldn't load your history</div>
                        <p className="text-sm text-white/60 mt-1">Check your internet and try again.</p>
                        <button onClick={() => setNonce(n => n + 1)} className="mt-4 px-6 py-2.5 rounded-xl font-bold bg-gradient-to-b from-sky-400 to-sky-600">Try again</button>
                    </div>
                )}

                {txs && txs.length === 0 && (
                    <div className="rounded-3xl border border-white/10 bg-white/[0.04] px-6 py-8 text-center">
                        <div className="relative mx-auto w-28 h-24">
                            <span className="absolute left-2 bottom-0 opacity-60"><LgCoin size={50} /></span>
                            <span className="absolute right-2 bottom-1 opacity-75"><LgCoin size={56} /></span>
                            <span className="absolute left-1/2 -ml-[34px] top-0 lg-float"><LgCoin size={68} /></span>
                        </div>
                        <div className="mt-3 font-display font-extrabold text-xl">No transactions yet</div>
                        <p className="text-sm text-white/60 mt-1">Coins you win or spend in games will show up here.</p>
                        <button onClick={() => navigate('/')} className="mt-5 inline-flex items-center gap-2 px-6 py-3 rounded-2xl font-bold text-amber-950 bg-gradient-to-b from-amber-200 to-amber-500 shadow-[0_8px_20px_-6px_rgba(245,158,11,0.7)]">
                            <Gamepad2 size={18} /> Play a game
                        </button>
                    </div>
                )}

                {txs && txs.length > 0 && (
                    <div className="space-y-5">
                        {groups.map((g, gi) => (
                            <section key={g.key}>
                                <div className="flex items-center justify-between px-1 mb-2">
                                    <span className="text-[11px] font-black uppercase tracking-[0.18em] text-white/50">{g.label}</span>
                                    <span className={`text-[12px] font-bold ${g.net >= 0 ? 'text-emerald-300/80' : 'text-rose-300/80'}`}>{g.net >= 0 ? '+' : '−'}{fmt(Math.abs(g.net))}</span>
                                </div>
                                <div className="rounded-3xl bg-white/[0.05] border border-white/10 divide-y divide-white/[0.06] overflow-hidden">
                                    {g.items.map((tx, i) => {
                                        const credit = tx.type === 'credit';
                                        const Icon = txIcon(tx);
                                        const d = new Date(tx.date);
                                        return (
                                            <motion.div key={tx.id ?? `${g.key}-${i}`}
                                                initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(gi * 4 + i, 14) * 0.03 }}
                                                className="flex items-center gap-3 px-3.5 py-3">
                                                <span className={`w-10 h-10 shrink-0 rounded-xl grid place-items-center ${credit ? 'bg-emerald-400/15 text-emerald-300' : 'bg-rose-400/15 text-rose-300'}`}>
                                                    <Icon size={19} />
                                                </span>
                                                <div className="min-w-0 flex-1">
                                                    <div className="text-[14px] font-semibold leading-snug line-clamp-2 break-words">{tx.description || (credit ? 'Coins received' : 'Coins spent')}</div>
                                                    <div className="text-[11px] text-white/40 mt-0.5">{Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</div>
                                                </div>
                                                <div className={`shrink-0 font-display font-extrabold text-[16px] ${credit ? 'text-emerald-300' : 'text-rose-300'}`}>
                                                    {credit ? '+' : '−'}{fmt(tx.amount)}
                                                </div>
                                            </motion.div>
                                        );
                                    })}
                                </div>
                            </section>
                        ))}
                        {txs.length >= 200 && <p className="text-center text-[11px] text-white/35">Showing your latest 200 transactions</p>}
                    </div>
                )}
            </main>
        </div>
    );
}
