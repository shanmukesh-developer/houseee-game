import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Flame, Sparkles, HelpCircle, RotateCcw, Plus, X, Check, SkipForward, Trophy, Home as HomeIcon } from 'lucide-react';
import { playSound } from '../utils/audio';
import { comboSound, burst, popText, ringBurst } from '../utils/rush';
import { reportGame } from '../utils/rewards';
import PortraitAvatar from '../components/Avatar';
import { AVATAR_IDS } from '../components/Avatar';

const SEEN_KEY = 'sv_seen_truthdare';

const PROMPTS = {
    chill: {
        truth: [
            'What is the weirdest food combination you secretly love?',
            'Who in this group would survive the longest on a deserted island?',
            'What is the last thing you searched on your phone?',
            'Have you ever pretended to laugh at a joke you did not get?',
            'What is your most-played song this month?',
            'What is one habit you wish you could quit tomorrow?',
            'Who here takes the longest to reply to texts?',
            'What was your funniest childhood misunderstanding?',
        ],
        dare: [
            'Speak in a dramatic movie-trailer voice until your next turn.',
            'Let the group pick a funny 1-word status for you to say out loud.',
            'Do your best 10-second slow-motion celebration dance.',
            'Balance on one foot while naming 5 movies in 10 seconds.',
            'Compliment everyone in the circle in under 15 seconds.',
            'Do 10 squats while keeping a completely straight face.',
            'Act out your favorite animal without making a sound until someone guesses.',
            'Hold an imaginary microphone and sing a 5-second chorus.',
        ],
    },
    college: {
        truth: [
            'What is the funniest excuse you used to skip a class or meeting?',
            'Who in this group is most likely to become famous?',
            'Have you ever walked into the wrong classroom or room and played it cool?',
            'What is the most chaotic group project memory you have?',
            'Who here would you trust to plan a surprise trip for the whole squad?',
            'What is one skill you bragged about having but actually googled?',
            'Have you ever slept through an important alarm?',
            'Who in this room has the best poker face?',
        ],
        dare: [
            'Give a 15-second TED Talk on why naps should be mandatory.',
            'Do a dramatic runway walk across the room and strike a pose.',
            'Imitate someone in the group for 10 seconds (keep it friendly!).',
            'Say the alphabet backwards as fast as you can for 10 seconds.',
            'Let the person to your left pose you like a statue for 20 seconds.',
            'Make up a 10-second rap about the person across from you.',
            'High-five everyone in the room with your non-dominant hand.',
            'Do your best news-anchor impression reporting on today’s weather.',
        ],
    },
    spicy: {
        truth: [
            'Who was your very first crush and how did you act around them?',
            'What is the boldest text you ever sent and immediately regretted?',
            'Have you ever had a crush on someone in your friend group?',
            'What is the most embarrassing autocorrect fail you have ever sent?',
            'If you had to go on a blind date set up by someone here, who picks?',
            'What is a green flag that instantly wins you over?',
            'What is the cheesiest pickup line you actually think is funny?',
            'Have you ever stalked someone’s profile and accidentally liked an old post?',
        ],
        dare: [
            'Deliver your best cheesy pickup line to the person across from you.',
            'Give a 10-second dramatic soap-opera confession to an imaginary camera.',
            'Let the group choose a celebrity and give them a 10-second hype speech.',
            'Wink at two people in the circle without laughing.',
            'Do your most confident "red carpet" pose and hold it for 8 seconds.',
            'Say "I am the main character" in 3 different accents.',
            'Serenade the player on your right with a 5-secondhummed love song.',
            'Rate everyone’s vibe in the room using only movie genres.',
        ],
    },
};

const VIBES = [
    { key: 'chill', label: 'Chill', desc: 'Classic party fun', color: '#38bdf8' },
    { key: 'college', label: 'College', desc: 'Campus & squad', color: '#a855f7' },
    { key: 'spicy', label: 'Bold', desc: 'PG-13 spicy', color: '#f43f5e' },
];

const PLAYER_COLORS = ['#f43f5e', '#3b82f6', '#22c55e', '#eab308', '#a855f7', '#ec4899', '#06b6d4', '#f97316'];

export default function TruthDare() {
    const navigate = useNavigate();
    const [phase, setPhase] = useState('setup'); // setup | spin | pick | prompt | over
    const [vibe, setVibe] = useState('college');
    const [players, setPlayers] = useState([
        { id: 1, name: 'Player 1', avatar: 'a1', score: 0, done: 0 },
        { id: 2, name: 'Player 2', avatar: 'a9', score: 0, done: 0 },
        { id: 3, name: 'Player 3', avatar: 'a3', score: 0, done: 0 },
    ]);
    const [newName, setNewName] = useState('');
    const [howOpen, setHowOpen] = useState(() => { try { return !localStorage.getItem(SEEN_KEY); } catch { return false; } });
    const [angle, setAngle] = useState(0);
    const [spinning, setSpinning] = useState(false);
    const [activeIdx, setActiveIdx] = useState(0);
    const [card, setCard] = useState(null); // { kind: 'truth' | 'dare', text }
    const [rounds, setRounds] = useState(0);
    const [streak, setStreak] = useState(0);
    const spinRef = useRef({ raf: 0, angle: 0 });
    const usedRef = useRef({ truth: new Set(), dare: new Set() });

    useEffect(() => () => cancelAnimationFrame(spinRef.current.raf), []);

    const closeHow = () => {
        setHowOpen(false);
        try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* ignore */ }
    };

    const addPlayer = (e) => {
        e?.preventDefault();
        const name = newName.trim().slice(0, 14);
        if (!name || players.length >= 8) return;
        const avatar = AVATAR_IDS[(players.length * 3) % AVATAR_IDS.length];
        setPlayers(p => [...p, { id: Date.now(), name, avatar, score: 0, done: 0 }]);
        setNewName('');
        playSound('pop', { shakeScreen: false });
    };

    const removePlayer = (id) => {
        if (players.length <= 2) return;
        setPlayers(p => p.filter(x => x.id !== id));
    };

    const spinBottle = () => {
        if (spinning) return;
        setSpinning(true);
        playSound('dice', { shakeScreen: false });
        const targetIdx = Math.floor(Math.random() * players.length);
        const slice = 360 / players.length;
        const targetDeg = targetIdx * slice;
        const extraSpins = 360 * (4 + Math.floor(Math.random() * 2));
        const start = spinRef.current.angle;
        const currentMod = ((start % 360) + 360) % 360;
        const delta = ((targetDeg - currentMod + 360) % 360) + extraSpins;
        const end = start + delta;
        const dur = 2100;
        const t0 = performance.now();

        const step = (now) => {
            const p = Math.min(1, (now - t0) / dur);
            const eased = 1 - Math.pow(1 - p, 3.2);
            const cur = start + delta * eased;
            spinRef.current.angle = cur;
            setAngle(cur);
            if (p < 1) {
                spinRef.current.raf = requestAnimationFrame(step);
            } else {
                spinRef.current.angle = end;
                setSpinning(false);
                setActiveIdx(targetIdx);
                setPhase('pick');
                playSound('turn', { shakeScreen: false });
                ringBurst(window.innerWidth / 2, window.innerHeight * 0.42, { color: PLAYER_COLORS[targetIdx % PLAYER_COLORS.length], size: 70, scale: 3 });
            }
        };
        spinRef.current.raf = requestAnimationFrame(step);
    };

    const pickKind = (kind) => {
        const pool = PROMPTS[vibe][kind];
        const used = usedRef.current[kind];
        let avail = pool.filter((_, i) => !used.has(i));
        if (!avail.length) {
            used.clear();
            avail = pool;
        }
        const text = avail[Math.floor(Math.random() * avail.length)];
        const idx = pool.indexOf(text);
        if (idx >= 0) used.add(idx);
        setCard({ kind, text });
        setPhase('prompt');
        playSound('draw', { shakeScreen: false });
    };

    const completePrompt = (didIt) => {
        const nextRounds = rounds + 1;
        setRounds(nextRounds);
        if (didIt) {
            const nextStreak = streak + 1;
            setStreak(nextStreak);
            const pts = 10 + Math.min(20, (nextStreak - 1) * 5);
            setPlayers(ps => ps.map((p, i) => (i === activeIdx ? { ...p, score: p.score + pts, done: p.done + 1 } : p)));
            comboSound(Math.min(8, nextStreak + 1));
            burst(window.innerWidth / 2, window.innerHeight * 0.45, { count: 22, spread: 130 });
            popText(nextStreak >= 3 ? `STREAK ×${nextStreak}! +${pts}` : `NICE! +${pts}`, { y: window.innerHeight * 0.36, size: 32, tone: 'gold' });
        } else {
            setStreak(0);
            playSound('error', { shakeScreen: false });
            popText('CHICKENED OUT!', { y: window.innerHeight * 0.38, size: 26, tone: 'red' });
        }
        if (nextRounds >= players.length * 3) {
            reportGame('win', { bonus: Math.min(40, nextRounds * 2) });
            playSound('win');
            setPhase('over');
        } else {
            setCard(null);
            setPhase('spin');
        }
    };

    const resetGame = () => {
        setPlayers(ps => ps.map(p => ({ ...p, score: 0, done: 0 })));
        setRounds(0);
        setStreak(0);
        setCard(null);
        setPhase('spin');
    };

    const sorted = [...players].sort((a, b) => b.score - a.score);
    const activePlayer = players[activeIdx] || players[0];

    return (
        <div className="min-h-screen flex flex-col text-white bg-[radial-gradient(ellipse_at_top,#581c87_0%,#1e1b4b_50%,#090a1a_100%)] pb-[max(env(safe-area-inset-bottom),16px)]">
            <header className="flex items-center gap-2 px-4 pt-[max(env(safe-area-inset-top),12px)] pb-3">
                <button onClick={() => navigate('/')} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Back"><ArrowLeft size={20} /></button>
                <div className="flex-1 min-w-0">
                    <h1 className="font-display font-extrabold text-xl leading-none">Truth or Dare</h1>
                    <div className="text-[11px] font-bold text-fuchsia-200/75 mt-0.5 capitalize">{vibe} vibe · {players.length} players</div>
                </div>
                <button onClick={() => setHowOpen(true)} className="w-10 h-10 rounded-xl grid place-items-center bg-white/10 border border-white/15" aria-label="How to play"><HelpCircle size={18} /></button>
            </header>

            <main className="flex-1 flex flex-col max-w-md w-full mx-auto px-4">
                {phase === 'setup' && (
                    <div className="space-y-4 pt-2">
                        <div>
                            <div className="text-[11px] font-black uppercase tracking-[0.2em] text-fuchsia-200/75 mb-2">Pick party vibe</div>
                            <div className="grid grid-cols-3 gap-2">
                                {VIBES.map(v => (
                                    <button key={v.key} onClick={() => setVibe(v.key)}
                                        className={`rounded-2xl p-3 text-left border transition-all ${vibe === v.key ? 'bg-white/15 border-white/45 shadow-lg scale-[1.02]' : 'bg-white/[0.05] border-white/10 opacity-75'}`}>
                                        <div className="font-display font-extrabold text-sm" style={{ color: v.color }}>{v.label}</div>
                                        <div className="text-[10px] text-slate-300 mt-0.5">{v.desc}</div>
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div>
                            <div className="text-[11px] font-black uppercase tracking-[0.2em] text-fuchsia-200/75 mb-2">Players ({players.length}/8)</div>
                            <div className="space-y-2 max-h-[34vh] overflow-y-auto no-scrollbar">
                                {players.map((p, i) => (
                                    <div key={p.id} className="flex items-center gap-2.5 rounded-2xl px-3 py-2 bg-white/[0.07] border border-white/10">
                                        <PortraitAvatar id={p.avatar} size={32} />
                                        <span className="flex-1 font-bold text-sm truncate">{p.name}</span>
                                        <span className="w-2.5 h-2.5 rounded-full" style={{ background: PLAYER_COLORS[i % PLAYER_COLORS.length] }} />
                                        {players.length > 2 && (
                                            <button onClick={() => removePlayer(p.id)} className="p-1.5 rounded-lg text-white/50 hover:text-rose-300" aria-label={`Remove ${p.name}`}><X size={15} /></button>
                                        )}
                                    </div>
                                ))}
                            </div>
                            {players.length < 8 && (
                                <form onSubmit={addPlayer} className="mt-2.5 flex gap-2">
                                    <input value={newName} onChange={e => setNewName(e.target.value)} maxLength={14} placeholder="Add player name…"
                                        className="flex-1 min-w-0 rounded-xl bg-black/30 border border-white/15 px-3 py-2.5 text-sm outline-none focus:border-fuchsia-400" />
                                    <button type="submit" disabled={!newName.trim()} className="px-4 rounded-xl bg-fuchsia-500 font-bold disabled:opacity-40 flex items-center gap-1"><Plus size={16} /> Add</button>
                                </form>
                            )}
                        </div>

                        <button onClick={() => setPhase('spin')} className="btn-primary w-full text-lg" style={{ background: 'linear-gradient(135deg,#ec4899,#8b5cf6)' }}>
                            <Sparkles size={19} /> Start Party
                        </button>
                    </div>
                )}

                {(phase === 'spin' || phase === 'pick' || phase === 'prompt') && (
                    <div className="flex-1 flex flex-col justify-between py-2">
                        <div className="flex items-center justify-between text-xs font-bold text-fuchsia-200/80">
                            <span>Round {rounds + 1} / {players.length * 3}</span>
                            {streak >= 2 && <span className="inline-flex items-center gap-1 text-amber-300"><Flame size={14} /> Streak ×{streak}</span>}
                        </div>

                        {/* Bottle Circle */}
                        <div className="relative mx-auto my-2 w-[280px] h-[280px] rounded-full border border-white/15 bg-white/[0.04] grid place-items-center shadow-[0_20px_50px_rgba(0,0,0,0.6)]">
                            {players.map((p, i) => {
                                const a = ((i / players.length) * 360 - 90) * (Math.PI / 180);
                                const r = 108;
                                const x = Math.cos(a) * r;
                                const y = Math.sin(a) * r;
                                const isActive = phase !== 'spin' && i === activeIdx;
                                return (
                                    <div key={p.id} className={`absolute flex flex-col items-center transition-transform ${isActive ? 'scale-115 z-10' : 'opacity-85'}`}
                                        style={{ transform: `translate(${x}px, ${y}px)` }}>
                                        <div className={`rounded-full p-0.5 ${isActive ? 'ring-2 ring-amber-300 shadow-[0_0_16px_#fbbf24]' : ''}`}>
                                            <PortraitAvatar id={p.avatar} size={38} />
                                        </div>
                                        <span className="mt-0.5 px-1.5 py-0.2 rounded bg-black/70 text-[10px] font-bold max-w-[64px] truncate">{p.name}</span>
                                    </div>
                                );
                            })}

                            {/* Spinning Bottle SVG */}
                            <div style={{ transform: `rotate(${angle}deg)`, willChange: 'transform' }} className="pointer-events-none">
                                <svg width="46" height="110" viewBox="0 0 46 110" aria-hidden>
                                    <path d="M18 6 L28 6 L29 22 C35 30 38 40 38 56 L38 96 C38 102 33 106 27 106 L19 106 C13 106 8 102 8 96 L8 56 C8 40 11 30 17 22 Z"
                                        fill="url(#tdBottle)" stroke="#fde68a" strokeWidth="2" />
                                    <rect x="17" y="2" width="12" height="6" rx="2" fill="#f59e0b" />
                                    <defs>
                                        <linearGradient id="tdBottle" x1="0" y1="0" x2="1" y2="1">
                                            <stop offset="0" stopColor="#f472b6" />
                                            <stop offset="1" stopColor="#7c3aed" />
                                        </linearGradient>
                                    </defs>
                                </svg>
                            </div>
                        </div>

                        {phase === 'spin' && (
                            <button onClick={spinBottle} disabled={spinning} className="btn-primary w-full text-lg" style={{ background: 'linear-gradient(135deg,#ec4899,#8b5cf6)' }}>
                                {spinning ? 'Spinning…' : 'Spin the Bottle!'}
                            </button>
                        )}

                        {phase === 'pick' && (
                            <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="rounded-3xl p-4 bg-white/[0.08] border border-white/15 text-center space-y-3">
                                <div className="text-xs font-black uppercase tracking-[0.2em] text-amber-300">It landed on</div>
                                <div className="font-display font-black text-2xl">{activePlayer?.name}!</div>
                                <div className="grid grid-cols-2 gap-2.5">
                                    <button onClick={() => pickKind('truth')} className="py-3.5 rounded-2xl font-black text-lg bg-gradient-to-b from-sky-400 to-blue-600 shadow-lg active:scale-95 transition-transform">TRUTH</button>
                                    <button onClick={() => pickKind('dare')} className="py-3.5 rounded-2xl font-black text-lg bg-gradient-to-b from-rose-400 to-pink-600 shadow-lg active:scale-95 transition-transform">DARE</button>
                                </div>
                            </motion.div>
                        )}

                        {phase === 'prompt' && card && (
                            <motion.div initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="rounded-3xl p-5 bg-gradient-to-b from-white/[0.12] to-white/[0.04] border border-white/20 text-center space-y-4">
                                <span className={`inline-block px-3 py-1 rounded-full text-[11px] font-black uppercase tracking-[0.2em] ${card.kind === 'truth' ? 'bg-sky-500/25 text-sky-200' : 'bg-rose-500/25 text-rose-200'}`}>
                                    {activePlayer?.name} · {card.kind}
                                </span>
                                <p className="font-display font-bold text-xl leading-snug">{card.text}</p>
                                <div className="grid grid-cols-2 gap-2.5">
                                    <button onClick={() => completePrompt(false)} className="py-3 rounded-2xl font-bold bg-white/10 border border-white/15 flex items-center justify-center gap-1.5"><SkipForward size={17} /> Skip</button>
                                    <button onClick={() => completePrompt(true)} className="py-3 rounded-2xl font-black bg-gradient-to-b from-emerald-300 to-emerald-500 text-emerald-950 flex items-center justify-center gap-1.5"><Check size={18} /> Done!</button>
                                </div>
                            </motion.div>
                        )}
                    </div>
                )}

                {phase === 'over' && (
                    <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="my-auto rounded-3xl p-5 bg-gradient-to-b from-[#3b0764] to-[#1e1b4b] border border-white/20 text-center space-y-4 shadow-2xl">
                        <Trophy size={36} className="mx-auto text-amber-300" />
                        <h2 className="font-display font-black text-3xl">Party Complete!</h2>
                        <div className="space-y-2 text-left">
                            {sorted.map((p, i) => (
                                <div key={p.id} className={`flex items-center gap-2.5 rounded-2xl px-3 py-2 ${i === 0 ? 'bg-amber-400/20 border border-amber-300/40' : 'bg-white/[0.06]'}`}>
                                    <span className="font-black w-5 text-center">{i + 1}</span>
                                    <PortraitAvatar id={p.avatar} size={28} />
                                    <span className="flex-1 font-bold text-sm truncate">{p.name}</span>
                                    <span className="font-black text-amber-300 tabular-nums">{p.score} pts</span>
                                </div>
                            ))}
                        </div>
                        <div className="grid grid-cols-2 gap-2.5 pt-2">
                            <button onClick={() => navigate('/')} className="py-3 rounded-2xl font-bold bg-white/10 border border-white/15 flex items-center justify-center gap-1.5"><HomeIcon size={17} /> Home</button>
                            <button onClick={resetGame} className="py-3 rounded-2xl font-black bg-gradient-to-b from-amber-300 to-amber-500 text-amber-950 flex items-center justify-center gap-1.5"><RotateCcw size={17} /> Play Again</button>
                        </div>
                    </motion.div>
                )}
            </main>

            <AnimatePresence>
                {howOpen && (
                    <motion.div className="fixed inset-0 z-50 grid place-items-center bg-black/75 px-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={closeHow}>
                        <motion.div initial={{ scale: 0.9 }} animate={{ scale: 1 }} onClick={e => e.stopPropagation()} className="w-full max-w-xs rounded-3xl p-5 bg-[#1e1b4b] border border-white/20 text-center space-y-3">
                            <div className="text-[11px] font-black tracking-[0.25em] text-fuchsia-300">HOW TO PLAY</div>
                            <h3 className="font-display font-extrabold text-2xl">Truth or Dare</h3>
                            <p className="text-sm text-slate-300 leading-relaxed">Add 2–8 friends, pick a vibe (Chill, College, or Bold), and spin the bottle. Complete truths or dares to build your party streak!</p>
                            <button onClick={closeHow} className="btn-primary w-full" style={{ background: 'linear-gradient(135deg,#ec4899,#8b5cf6)' }}>Let's Go</button>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}
