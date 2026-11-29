import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Coins, Layers, ArrowDownUp, ChevronLeft, ChevronRight, Trophy, Info, FastForward, Users } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { playSound } from '../utils/audio';
import { AppContext } from '../context/AppContext';
import {
    buildDeck, shuffle, isJoker, classify, checkDeclaration, groupsDeadwood, orderGroup, sortGroups,
    deadwoodInfo, discardOptions, botDrawChoice, botAfterDraw, rankLabel,
} from './rummy/engine';
import { PlayingCard, CardBack, CardDefs } from './rummy/Cards';

// ── Rummy: offline 13-card points rummy vs computer players (practice chips only) ──
const CHIP_KEY = 'sv_rummy_chips';
const START_CHIPS = 1000;
const TURN_SECS = 30;
const MAX_TURNS = 400;
const BOT_POOL = [
    { name: 'Arjun', avatar: '🦁', color: '#f59e0b' },
    { name: 'Meera', avatar: '🦚', color: '#22d3ee' },
    { name: 'Kabir', avatar: '🐯', color: '#f472b6' },
    { name: 'Isha', avatar: '🦋', color: '#a78bfa' },
    { name: 'Rohan', avatar: '🐺', color: '#60a5fa' },
    { name: 'Zara', avatar: '🦊', color: '#fb923c' },
];
const STAKES = [1, 2, 5];
const SEATS = { 2: ['top'], 3: ['tl', 'tr'], 4: ['left', 'top', 'right'] };
const SEAT_STYLE = {
    top: { left: '50%', top: 6, transform: 'translateX(-50%)' },
    tl: { left: '6%', top: 10 },
    tr: { right: '6%', top: 10 },
    left: { left: 2, top: '24%' },
    right: { right: 2, top: '24%' },
};
const LABEL = {
    pure: { long: 'Pure sequence ✓', short: 'Pure seq ✓', cls: 'bg-emerald-400/90 text-emerald-950' },
    seq: { long: 'Sequence', short: 'Sequence', cls: 'bg-sky-400/90 text-sky-950' },
    set: { long: 'Set', short: 'Set', cls: 'bg-amber-300/90 text-amber-950' },
    invalid: { long: 'Invalid', short: 'Invalid', cls: 'bg-black/55 text-rose-200 border border-rose-300/30' },
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const center = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
};
const readChips = () => {
    try {
        const v = parseInt(localStorage.getItem(CHIP_KEY), 10);
        return Number.isFinite(v) && v >= 0 ? v : START_CHIPS;
    } catch { return START_CHIPS; }
};
const avatarOf = (user) => {
    const a = user?.avatar;
    if (a && [...a].length <= 2) return a;
    if (user?.name) return user.name.trim().charAt(0).toUpperCase() || '🙂';
    return '🙂';
};

// hand layout: overlapping cards with a small gap between groups
function handLayout(groups, W) {
    const n = groups.reduce((t, g) => t + g.length, 0);
    const cw = W < 400 ? 50 : 56;
    const ch = Math.round(cw * 1.4);
    const ng = groups.length;
    let gap = 12;
    let step = n > 1 ? (W - cw - gap * (ng - 1)) / (n - 1) : 0;
    if (n > 1 && step < 16) { gap = 5; step = (W - cw - gap * (ng - 1)) / (n - 1); }
    step = Math.min(step, cw * 0.62);
    const total = cw + step * Math.max(0, n - 1) + gap * Math.max(0, ng - 1);
    let x = (W - total) / 2;
    const items = {};
    const spans = [];
    let order = 0;
    groups.forEach((gr, gi) => {
        const x0 = x;
        gr.forEach((id, k) => { items[id] = { x, gi, k, order: order++ }; x += step; });
        const lastX = x - step;
        spans.push({ x0, x1: gi === ng - 1 ? lastX + cw : lastX + step + gap * 0.5 });
        x += gap;
    });
    return { items, spans, cw, ch, step, gap };
}

function TimerRing({ secs, size, offset = 0 }) {
    const r = size / 2 - 2.5;
    return (
        <svg className="absolute inset-0 -rotate-90 pointer-events-none" width={size} height={size}>
            <circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(0,0,0,0.35)" strokeWidth="4" fill="none" />
            <circle cx={size / 2} cy={size / 2} r={r} strokeWidth="4" fill="none" pathLength="100" strokeDasharray="100" strokeLinecap="round"
                style={{ animation: `rummy-ring ${secs}s linear forwards`, animationDelay: `-${offset}s` }} />
        </svg>
    );
}

function Avatar({ p, size = 44, dim }) {
    return (
        <div className="rounded-full grid place-items-center border-2 border-white/75 shadow-[0_4px_10px_rgba(0,0,0,0.45)] relative overflow-hidden"
            style={{
                width: size, height: size, fontSize: size * 0.5,
                background: `radial-gradient(circle at 35% 28%, #ffffffaa 0%, ${p.color} 45%, #00000088 120%)`,
                filter: dim ? 'grayscale(0.85) brightness(0.7)' : undefined,
            }}>
            <span className="relative font-black text-white drop-shadow">{p.avatar}</span>
        </div>
    );
}

function MiniGroups({ groups, wr, w = 22 }) {
    if (!groups || !groups.length) return null;
    return (
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar pt-1 pb-0.5">
            {groups.map((g, gi) => {
                const k = classify(g, wr);
                return (
                    <div key={gi} className="shrink-0 flex flex-col items-start">
                        <div className="flex">
                            {g.map((c, i) => (
                                <div key={c.id} style={{ marginLeft: i ? -w * 0.48 : 0 }} className="drop-shadow-[0_1px_1px_rgba(0,0,0,0.4)]">
                                    <PlayingCard card={c} wr={wr} w={w} />
                                </div>
                            ))}
                        </div>
                        {g.length > 1 && <span className={`mt-0.5 px-1 rounded text-[7px] font-black ${LABEL[k].cls}`}>{LABEL[k].short}</span>}
                    </div>
                );
            })}
        </div>
    );
}

// ── table ───────────────────────────────────────────────────────
function RummyTable({ config, chips, setChips, onLeave, onExit, me }) {
    const n = config.players;
    const stake = config.stake;
    const G = useRef(null);
    const [, setTick] = useState(0);
    const rerender = useCallback(() => setTick((t) => t + 1), []);
    const [flights, setFlights] = useState([]);
    const [selected, setSelected] = useState([]);
    const [drag, setDrag] = useState(null);
    const [modal, setModal] = useState(null);
    const [summary, setSummary] = useState(null);
    const [toast, setToast] = useState(null);
    const [banner, setBanner] = useState(null);
    const [vw, setVw] = useState(() => window.innerWidth);
    const vwRef = useRef(vw);
    vwRef.current = vw;
    const deckRef = useRef(null);
    const pileRef = useRef(null);
    const handRef = useRef(null);
    const oppRefs = useRef([]);
    const roundRef = useRef(0);
    const alive = useRef(true);
    const flyId = useRef(0);
    const dragRef = useRef(null);
    const toastT = useRef(null);
    const dealerRef = useRef(Math.floor(Math.random() * n));
    const seatsRef = useRef(null);
    if (!seatsRef.current) {
        const bots = shuffle(BOT_POOL).slice(0, n - 1).map((b) => ({ ...b, isBot: true, skill: 0.72 + Math.random() * 0.16 }));
        seatsRef.current = [{ name: me.name, avatar: me.avatar, color: '#facc15', isBot: false }, ...bots];
    }

    const handW = Math.min(vw, 520) - 16;
    const stale = (rid) => !alive.current || rid !== roundRef.current;

    const showToast = useCallback((text) => {
        clearTimeout(toastT.current);
        setToast({ text, id: Date.now() });
        toastT.current = setTimeout(() => setToast(null), 2200);
    }, []);
    const showBanner = useCallback((text, tone = 'gold') => {
        const id = Date.now() + Math.random();
        setBanner({ text, tone, id });
        setTimeout(() => setBanner((b) => (b && b.id === id ? null : b)), 1500);
    }, []);

    const fly = useCallback((from, to, card, faceUp, dur = 0.36, w = 46) => new Promise((res) => {
        if (!from || !to) { res(); return; }
        const id = ++flyId.current;
        let done = false;
        const finish = () => {
            if (done) return;
            done = true;
            setFlights((f) => f.filter((x) => x.id !== id));
            res();
        };
        setFlights((f) => [...f, { id, from, to, card, faceUp, dur, w, finish }]);
        setTimeout(finish, dur * 1000 + 300);
    }), []);

    // ── state helpers (mutate G.current) ────────────────────────
    const cardsById = (g) => {
        const m = {};
        g.players[0].hand.forEach((c) => { m[c.id] = c; });
        return m;
    };
    const myGroupCards = (g, excludeId) => {
        const m = cardsById(g);
        return g.myGroups.map((gr) => gr.filter((id) => id !== excludeId && m[id]).map((id) => m[id])).filter((gr) => gr.length);
    };
    const speed = () => (G.current && G.current.players[0].status !== 'active' ? 0.35 : 1);

    const applyDraw = (g, pi, src) => {
        if (src === 'closed' && !g.deck.length) {
            const top = g.open.pop();
            g.deck = shuffle(g.open);
            g.open = top ? [top] : [];
            if (g.deck.length) showToast('Closed deck reshuffled from the open pile');
        }
        const card = src === 'open' ? g.open.pop() : g.deck.pop();
        if (!card) return null;
        g.players[pi].hand.push(card);
        g.drawnOpenId = src === 'open' ? card.id : null;
        if (pi === 0) { g.myGroups = [...g.myGroups, [card.id]]; g.lastDrawnId = card.id; }
        g.phase = 'discard';
        return card;
    };
    const applyDiscard = (g, pi, id) => {
        const p = g.players[pi];
        const idx = p.hand.findIndex((c) => c.id === id);
        if (idx < 0) return null;
        const [card] = p.hand.splice(idx, 1);
        if (pi === 0) { g.myGroups = g.myGroups.map((gr) => gr.filter((x) => x !== id)).filter((gr) => gr.length); g.lastDrawnId = null; }
        g.open.push(card);
        p.turns++;
        g.phase = 'passing';
        return card;
    };
    const applyDrop = (g, pi) => {
        const p = g.players[pi];
        p.status = 'dropped';
        p.penalty = p.turns === 0 ? 20 : 40;
        g.phase = 'passing';
    };
    const nextActive = (g) => {
        let i = g.turn;
        do { i = (i + 1) % n; } while (g.players[i].status !== 'active');
        g.turn = i;
    };

    // ── round end ───────────────────────────────────────────────
    const endRound = (rid, wi, how) => {
        const g = G.current;
        if (!g || g.phase === 'over') return;
        g.phase = 'over';
        g.busy = true;
        g.hidden.clear();
        const wr = g.wr;
        const info = {};
        const scoreOf = (i) => {
            if (info[i]) return info[i];
            const p = g.players[i];
            let r = deadwoodInfo(p.hand, wr);
            if (i === 0) {
                const own = myGroupCards(g);
                const ownPts = groupsDeadwood(own, wr);
                if (ownPts <= r.pts) r = { pts: ownPts, groups: own };
            }
            info[i] = r;
            return r;
        };
        if (wi == null || wi < 0) {
            let best = Infinity;
            g.players.forEach((p, i) => {
                if (p.status !== 'active') return;
                const d = scoreOf(i).pts;
                if (d < best) { best = d; wi = i; }
            });
            if (wi == null || wi < 0) wi = 0;
        }
        const rows = g.players.map((p, i) => {
            let pts = 0, groups = null, status = p.status;
            if (i === wi) {
                status = 'winner';
                groups = p.declared || scoreOf(i).groups;
            } else if (p.status === 'dropped' || p.status === 'wrong') {
                pts = p.penalty;
                groups = p.status === 'wrong' ? p.declared : null;
            } else {
                const r = scoreOf(i);
                pts = r.pts;
                groups = r.groups;
                status = 'lost';
            }
            return { name: p.name, avatar: p.avatar, color: p.color, isMe: i === 0, status, pts, groups, reason: p.wrongReason };
        });
        const pot = rows.reduce((t, r) => t + r.pts, 0);
        rows.forEach((r, i) => { r.chips = i === wi ? pot * stake : -r.pts * stake; });
        if (!g.settled) {
            g.settled = true;
            setChips((c) => c + rows[0].chips);
        }
        setSelected([]);
        setModal(null);
        setSummary({ rows, wi, how, wr, cut: g.cut, pot });
        playSound(wi === 0 ? 'win' : 'lose');
        rerender();
    };

    const beginTurn = (rid) => {
        const g = G.current;
        const act = g.players.filter((p) => p.status === 'active');
        if (act.length <= 1) { endRound(rid, g.players.indexOf(act[0]), 'last'); return; }
        g.turnId++;
        g.phase = 'draw';
        g.drawnOpenId = null;
        g.turnStart = Date.now();
        g.busy = false;
        rerender();
        if (g.players[g.turn].isBot) botTurn(rid);
        else playSound('turn', { shakeScreen: false });
    };
    const advance = (rid) => {
        const g = G.current;
        if (stale(rid) || g.phase === 'over') return;
        const act = g.players.filter((p) => p.status === 'active');
        if (act.length <= 1) { endRound(rid, g.players.indexOf(act[0]), 'last'); return; }
        nextActive(g);
        g.totalTurns++;
        if (g.totalTurns > MAX_TURNS) { endRound(rid, null, 'limit'); return; }
        beginTurn(rid);
    };

    const finishDeclare = async (rid, pi, finishId, groups) => {
        const g = G.current;
        const p = g.players[pi];
        const fromEl = pi === 0 ? document.querySelector(`[data-rcard="${finishId}"]`) : oppRefs.current[pi];
        const from = center(fromEl);
        g.busy = true;
        const card = applyDiscard(g, pi, finishId);
        if (!card) { g.busy = false; return; }
        g.hidden.add(card.id);
        setSelected([]);
        rerender();
        playSound('place', { shakeScreen: false, haptic: pi === 0 });
        await fly(from, center(pileRef.current), card, true, 0.34, 46);
        if (stale(rid)) return;
        g.hidden.delete(card.id);
        const chk = checkDeclaration(groups, g.wr);
        p.declared = groups;
        if (chk.valid) {
            playSound('combo');
            showBanner(pi === 0 ? 'Valid declaration!' : `${p.name} declared!`, 'gold');
            rerender();
            await sleep(1200);
            if (stale(rid)) return;
            endRound(rid, pi, 'declare');
        } else {
            p.status = 'wrong';
            p.penalty = 80;
            p.wrongReason = chk.reason;
            playSound('error');
            showBanner(pi === 0 ? 'Invalid declaration · 80 pts' : `${p.name}: wrong show (80)`, 'red');
            if (pi === 0) showToast(chk.reason);
            rerender();
            await sleep(1300);
            if (stale(rid)) return;
            advance(rid);
        }
    };

    const botTurn = async (rid) => {
        const g = G.current;
        const pi = g.turn;
        const p = g.players[pi];
        g.busy = true;
        rerender();
        await sleep((850 + Math.random() * 700) * speed());
        if (stale(rid)) return;
        const choice = botDrawChoice(p.hand, g.wr, g.open[g.open.length - 1], p.turns, p.skill);
        if (choice === 'drop') {
            applyDrop(g, pi);
            showBanner(`${p.name} dropped`, 'plain');
            playSound('tap', { haptic: false, shakeScreen: false });
            rerender();
            await sleep(700 * speed());
            if (stale(rid)) return;
            advance(rid);
            return;
        }
        const from = center(choice === 'open' ? pileRef.current : deckRef.current);
        const card = applyDraw(g, pi, choice);
        if (!card) { endRound(rid, null, 'limit'); return; }
        g.hidden.add(card.id);
        rerender();
        playSound('pop', { haptic: false, shakeScreen: false });
        await fly(from, center(oppRefs.current[pi]), card, choice === 'open', 0.36 * Math.max(speed(), 0.6), 38);
        if (stale(rid)) return;
        g.hidden.delete(card.id);
        rerender();
        await sleep((500 + Math.random() * 500) * speed());
        if (stale(rid)) return;
        const act = botAfterDraw(p.hand, g.wr, g.drawnOpenId, p.skill);
        if (act.declare) { finishDeclare(rid, pi, act.declare.finishId, act.declare.groups); return; }
        const from2 = center(oppRefs.current[pi]);
        const dc = applyDiscard(g, pi, act.discard);
        g.hidden.add(dc.id);
        rerender();
        playSound('place', { haptic: false, shakeScreen: false });
        await fly(from2, center(pileRef.current), dc, true, 0.34 * Math.max(speed(), 0.6), 40);
        if (stale(rid)) return;
        g.hidden.delete(dc.id);
        rerender();
        advance(rid);
    };

    // Skip: finish the round instantly once you are out of it
    const simulateRest = () => {
        const g = G.current;
        if (!g || g.phase === 'over' || g.players[0].status === 'active') return;
        const rid = ++roundRef.current;
        setFlights([]);
        g.hidden.clear();
        for (let guard = 0; guard < 3000; guard++) {
            const act = g.players.filter((p) => p.status === 'active');
            if (act.length <= 1) { endRound(rid, g.players.indexOf(act[0]), 'last'); return; }
            if (g.phase === 'passing' || g.players[g.turn].status !== 'active') {
                nextActive(g);
                g.phase = 'draw';
                g.drawnOpenId = null;
                g.totalTurns++;
                if (g.totalTurns > MAX_TURNS) { endRound(rid, null, 'limit'); return; }
                continue;
            }
            const pi = g.turn;
            const p = g.players[pi];
            if (g.phase === 'draw') {
                const ch = botDrawChoice(p.hand, g.wr, g.open[g.open.length - 1], p.turns, p.skill);
                if (ch === 'drop') { applyDrop(g, pi); continue; }
                if (!applyDraw(g, pi, ch)) { endRound(rid, null, 'limit'); return; }
            }
            const a = botAfterDraw(p.hand, g.wr, g.drawnOpenId, p.skill);
            if (a.declare) {
                applyDiscard(g, pi, a.declare.finishId);
                p.declared = a.declare.groups;
                const chk = checkDeclaration(a.declare.groups, g.wr);
                if (chk.valid) { endRound(rid, pi, 'declare'); return; }
                p.status = 'wrong';
                p.penalty = 80;
            } else applyDiscard(g, pi, a.discard);
        }
        endRound(rid, null, 'limit');
    };

    // ── deal ────────────────────────────────────────────────────
    const startRound = async () => {
        const rid = ++roundRef.current;
        setSummary(null);
        setSelected([]);
        setModal(null);
        setFlights([]);
        const deck = buildDeck();
        const cut = deck.pop();
        const wr = cut.joker ? 1 : cut.r;
        dealerRef.current = (dealerRef.current + 1) % n;
        const players = seatsRef.current.map((s) => ({ ...s, hand: [], shown: 0, status: 'active', turns: 0, penalty: 0, declared: null, wrongReason: '' }));
        const g = {
            players, deck, open: [], cut, wr, turn: dealerRef.current, phase: 'deal', busy: true, hidden: new Set(),
            myGroups: [], turnId: 0, turnStart: 0, drawnOpenId: null, lastDrawnId: null, totalTurns: 0, settled: false,
        };
        G.current = g;
        rerender();
        await sleep(450);
        if (stale(rid)) return;
        playSound('draw', { shakeScreen: false });
        let last = Promise.resolve();
        for (let k = 0; k < 13; k++) {
            for (let j = 1; j <= n; j++) {
                const pi = (g.turn + j) % n;
                const p = g.players[pi];
                const card = g.deck.pop();
                p.hand.push(card);
                const to = pi === 0 ? center(handRef.current) : center(oppRefs.current[pi]);
                last = fly(center(deckRef.current), to, null, false, 0.3, 36).then(() => {
                    if (stale(rid)) return;
                    p.shown++;
                    if (pi === 0) g.myGroups = [p.hand.slice(0, p.shown).map((c) => c.id)];
                    rerender();
                });
                await sleep(n === 2 ? 70 : 48);
                if (stale(rid)) return;
            }
        }
        await last;
        await sleep(300);
        if (stale(rid)) return;
        g.myGroups = sortGroups(g.players[0].hand, wr);
        playSound('mark', { haptic: false, shakeScreen: false });
        rerender();
        const top = g.deck.pop();
        await fly(center(deckRef.current), center(pileRef.current), top, true, 0.35, 46);
        if (stale(rid)) return;
        g.open.push(top);
        g.turn = (g.turn + 1) % n;
        showBanner(`Wild joker: ${cut.joker ? 'A (joker cut)' : rankLabel(wr)}`, 'gold');
        await sleep(500);
        if (stale(rid)) return;
        beginTurn(rid);
    };

    useEffect(() => {
        alive.current = true;
        const onR = () => setVw(window.innerWidth);
        window.addEventListener('resize', onR);
        startRound();
        const rounds = roundRef;
        return () => {
            alive.current = false;
            rounds.current++;
            window.removeEventListener('resize', onR);
            clearTimeout(toastT.current);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // ── user actions ────────────────────────────────────────────
    const myTurnNow = () => {
        const g = G.current;
        return !!g && g.turn === 0 && g.players[0].status === 'active' && !g.busy && (g.phase === 'draw' || g.phase === 'discard');
    };
    const canDrawNow = () => myTurnNow() && G.current.phase === 'draw';
    const canDiscardNow = () => myTurnNow() && G.current.phase === 'discard';

    const userDraw = async (src) => {
        const g = G.current;
        if (!canDrawNow()) {
            if (g && g.turn === 0 && g.phase === 'discard' && !g.busy) showToast('You already picked — now discard a card');
            else if (g && g.phase !== 'deal' && g.phase !== 'over' && g.players[0].status === 'active' && g.turn !== 0) showToast('Wait for your turn');
            return;
        }
        if (src === 'open') {
            const top = g.open[g.open.length - 1];
            if (!top) return;
            if (isJoker(top, g.wr)) { showToast("Jokers can't be picked from the open pile"); playSound('error', { shakeScreen: false }); return; }
        }
        const rid = roundRef.current;
        g.busy = true;
        const from = center(src === 'open' ? pileRef.current : deckRef.current);
        const card = applyDraw(g, 0, src);
        if (!card) { endRound(rid, null, 'limit'); return; }
        g.hidden.add(card.id);
        rerender();
        playSound('pop', { shakeScreen: false });
        const L = handLayout(g.myGroups, Math.min(vwRef.current, 520) - 16);
        const hr = handRef.current?.getBoundingClientRect();
        const it = L.items[card.id];
        const to = hr && it ? { x: hr.left + it.x + L.cw / 2, y: hr.top + 16 + L.ch / 2 } : center(handRef.current);
        await fly(from, to, card, true, 0.38, L.cw);
        if (stale(rid)) return;
        g.hidden.delete(card.id);
        g.busy = false;
        rerender();
    };

    const userDiscard = async (id) => {
        const g = G.current;
        if (!canDiscardNow() || !id) return;
        if (id === g.drawnOpenId) { showToast("You can't discard the card you just picked from the open pile"); playSound('error', { shakeScreen: false }); return; }
        const rid = roundRef.current;
        g.busy = true;
        const from = center(document.querySelector(`[data-rcard="${id}"]`));
        const card = applyDiscard(g, 0, id);
        if (!card) { g.busy = false; return; }
        g.hidden.add(id);
        setSelected([]);
        rerender();
        playSound('place', { shakeScreen: false });
        await fly(from, center(pileRef.current), card, true, 0.34, 46);
        if (stale(rid)) return;
        g.hidden.delete(id);
        rerender();
        advance(rid);
    };

    const userDrop = () => {
        const g = G.current;
        setModal(null);
        if (!canDrawNow()) return;
        const rid = roundRef.current;
        applyDrop(g, 0);
        setSelected([]);
        showBanner(`You dropped · ${g.players[0].penalty} pts`, 'plain');
        playSound('tap', { shakeScreen: false });
        rerender();
        setTimeout(() => advance(rid), 500);
    };

    const autoPlay = async () => {
        const g = G.current;
        if (!myTurnNow()) return;
        showToast('Time up — auto play');
        if (g.phase === 'draw') await userDraw('closed');
        const g2 = G.current;
        if (!g2 || g2.turn !== 0 || g2.phase !== 'discard' || g2.busy) return;
        let id = g2.lastDrawnId;
        if (!id || id === g2.drawnOpenId || !g2.players[0].hand.some((c) => c.id === id)) {
            id = discardOptions(g2.players[0].hand, g2.wr, g2.drawnOpenId)[0]?.card.id;
        }
        userDiscard(id);
    };

    // turn timer for you
    useEffect(() => {
        const g = G.current;
        if (!g || summary || g.turn !== 0 || g.players[0].status !== 'active' || g.busy || !['draw', 'discard'].includes(g.phase)) return undefined;
        const left = Math.max(0, TURN_SECS * 1000 - (Date.now() - g.turnStart));
        const t = setTimeout(autoPlay, left);
        return () => clearTimeout(t);
    });

    // ── arranging cards ─────────────────────────────────────────
    const toggleSelect = (id) => {
        setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
        playSound('tap', { haptic: false, shakeScreen: false });
    };
    const sortHand = () => {
        const g = G.current;
        if (!g || g.phase === 'deal') return;
        g.myGroups = sortGroups(g.players[0].hand, g.wr);
        setSelected([]);
        playSound('mark', { shakeScreen: false });
        rerender();
    };
    const groupSelected = () => {
        const g = G.current;
        if (!g || selected.length < 2) { showToast('Tap 2 or more cards, then Group'); return; }
        const sel = new Set(selected);
        const m = cardsById(g);
        const firstGi = g.myGroups.findIndex((gr) => gr.some((id) => sel.has(id)));
        const picked = g.myGroups.flat().filter((id) => sel.has(id) && m[id]);
        const ordered = orderGroup(picked.map((id) => m[id]), g.wr).map((c) => c.id);
        const rest = g.myGroups.map((gr) => gr.filter((id) => !sel.has(id)));
        rest.splice(Math.max(0, firstGi), 0, ordered);
        g.myGroups = rest.filter((gr) => gr.length);
        setSelected([]);
        playSound('mark', { shakeScreen: false });
        rerender();
    };
    const moveSel = (dir) => {
        const g = G.current;
        if (!g || selected.length !== 1) { showToast('Tap one card to move it'); return; }
        const id = selected[0];
        const groups = g.myGroups.map((gr) => gr.slice());
        const gi = groups.findIndex((gr) => gr.includes(id));
        if (gi < 0) return;
        const k = groups[gi].indexOf(id);
        if (dir < 0) {
            if (k > 0) [groups[gi][k - 1], groups[gi][k]] = [groups[gi][k], groups[gi][k - 1]];
            else if (gi > 0) { groups[gi].splice(k, 1); groups[gi - 1].push(id); } else return;
        } else {
            if (k < groups[gi].length - 1) [groups[gi][k + 1], groups[gi][k]] = [groups[gi][k], groups[gi][k + 1]];
            else if (gi < groups.length - 1) { groups[gi].splice(k, 1); groups[gi + 1].unshift(id); } else return;
        }
        g.myGroups = groups.filter((gr) => gr.length);
        playSound('move', { haptic: false, shakeScreen: false });
        rerender();
    };

    const dropCardAt = (id, clientX, clientY) => {
        const g = G.current;
        const pr = pileRef.current?.getBoundingClientRect();
        if (pr && clientX > pr.left - 26 && clientX < pr.right + 26 && clientY > pr.top - 26 && clientY < pr.bottom + 26) {
            if (canDiscardNow()) { userDiscard(id); return; }
            showToast(g.turn === 0 && g.phase === 'draw' ? 'Pick a card first, then discard' : 'Wait for your turn to discard');
        }
        const hr = handRef.current?.getBoundingClientRect();
        if (!hr) return;
        const W = Math.min(vwRef.current, 520) - 16;
        const L = handLayout(g.myGroups, W);
        const cx = clientX - hr.left;
        const groups = g.myGroups.map((gr) => gr.filter((x) => x !== id));
        const flat = groups.flat();
        if (!flat.length) return;
        const lastId = flat[flat.length - 1];
        if (cx > L.items[lastId].x + L.cw + 6) {
            groups.push([id]);
        } else {
            let best = null, bd = Infinity;
            for (const fid of flat) {
                const it = L.items[fid];
                const c = it.x + Math.min(L.step, L.cw) / 2;
                const d = Math.abs(cx - c);
                if (d < bd) { bd = d; best = { fid, c }; }
            }
            const gi = groups.findIndex((gr) => gr.includes(best.fid));
            const k = groups[gi].indexOf(best.fid);
            groups[gi].splice(cx < best.c ? k : k + 1, 0, id);
        }
        g.myGroups = groups.filter((gr) => gr.length);
        playSound('move', { haptic: false, shakeScreen: false });
        rerender();
    };

    const onCardDown = (e, id) => {
        const g = G.current;
        if (!g || g.phase === 'deal' || summary || g.hidden.has(id)) return;
        dragRef.current = { id, sx: e.clientX, sy: e.clientY, moved: false };
    };
    const handlers = useRef({});
    handlers.current.move = (e) => {
        const d = dragRef.current;
        if (!d) return;
        const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
        if (!d.moved && Math.hypot(dx, dy) < 8) return;
        d.moved = true;
        setDrag({ id: d.id, dx, dy });
    };
    handlers.current.up = (e) => {
        const d = dragRef.current;
        dragRef.current = null;
        if (!d) return;
        if (!d.moved) { toggleSelect(d.id); return; }
        dropCardAt(d.id, e.clientX, e.clientY);
        setDrag(null);
    };
    useEffect(() => {
        const mv = (e) => handlers.current.move(e);
        const up = (e) => handlers.current.up(e);
        window.addEventListener('pointermove', mv);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', up);
        return () => {
            window.removeEventListener('pointermove', mv);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', up);
        };
    }, []);

    const openDeclare = () => {
        const g = G.current;
        if (!canDiscardNow()) return;
        let fid = selected.length === 1 ? selected[0] : readyId;
        if (!fid) { showToast('Tap the card to finish with (it goes to the pile), then Declare'); return; }
        if (fid === g.drawnOpenId) { showToast("You can't finish with the card you just picked"); return; }
        setModal({ type: 'declare', finishId: fid });
    };

    const leaveTable = (toHome) => {
        const g = G.current;
        if (g && g.phase !== 'over' && g.phase !== 'deal' && !g.settled) {
            const p = g.players[0];
            const pen = p.status === 'active' ? (p.turns === 0 ? 20 : 40) : p.penalty;
            g.settled = true;
            setChips((c) => c - pen * stake);
        }
        roundRef.current++;
        if (toHome) onExit(); else onLeave();
    };
    const onBack = () => {
        const g = G.current;
        if (g && g.phase !== 'over' && g.phase !== 'deal' && !g.settled) setModal({ type: 'leave' });
        else leaveTable(true);
    };
    const nextRound = () => {
        if (chips < 80 * stake) { setChips(START_CHIPS); showToast('Practice chips refilled to 1,000'); }
        playSound('coin', { shakeScreen: false });
        startRound();
    };

    // ── derived view state ──────────────────────────────────────
    const g = G.current;
    if (!g) return <div className="fixed inset-0 bg-[#06190f]" />;
    const wr = g.wr;
    const meP = g.players[0];
    const myTurn = myTurnNow();
    const canDraw = myTurn && g.phase === 'draw';
    const canDiscard = myTurn && g.phase === 'discard';
    const groupsCards = myGroupCards(g);
    const L = handLayout(g.myGroups, handW);
    const cmap = cardsById(g);
    const myPts = groupsDeadwood(groupsCards, wr);
    let readyId = null;
    if (canDiscard) {
        for (const id of g.myGroups.flat()) {
            if (id === g.drawnOpenId) continue;
            if (checkDeclaration(myGroupCards(g, id), wr).valid) { readyId = id; break; }
        }
    }
    const pileVisible = g.open.filter((c) => !g.hidden.has(c.id));
    const pileTop = pileVisible[pileVisible.length - 1];
    const pileUnder = pileVisible[pileVisible.length - 2];
    const deckCount = g.deck.length;
    const curP = g.players[g.turn];
    const meOut = meP.status !== 'active';

    let status;
    if (g.phase === 'deal') status = 'Dealing cards…';
    else if (g.phase === 'over') status = 'Round over';
    else if (meOut) status = meP.status === 'dropped' ? `You dropped (${meP.penalty} pts) — watching the round` : 'Wrong show (80 pts) — watching the round';
    else if (g.turn === 0) {
        if (g.phase === 'draw') status = 'Your turn — pick from the closed deck or open pile';
        else if (readyId) status = 'Your hand is ready! Tap Declare to show';
        else status = 'Tap a card and Discard, or drag it to the open pile';
    } else status = `${curP.name} is thinking…`;

    const seatNames = SEATS[n];
    const turnElapsed = g.turnStart ? Math.min(TURN_SECS, (Date.now() - g.turnStart) / 1000) : 0;

    return (
        <div className="fixed inset-0 flex flex-col text-white select-none overflow-hidden bg-[radial-gradient(ellipse_at_top,#1d5a3c_0%,#0c3323_45%,#04140c_100%)]">
            <style>{`
                @keyframes rummy-ring { 0% { stroke-dashoffset: 0; stroke: #fde047; } 70% { stroke: #fde047; } 100% { stroke-dashoffset: 100; stroke: #ef4444; } }
                @keyframes rummy-breathe { 0%,100% { box-shadow: 0 0 0 0 rgba(250,204,21,0); } 50% { box-shadow: 0 0 16px 4px rgba(250,204,21,0.5); } }
                @keyframes rummy-pulse { 0%,100% { box-shadow: 0 0 0 2px rgba(253,224,71,0.55), 0 0 10px 2px rgba(253,224,71,0.25); } 50% { box-shadow: 0 0 0 2px rgba(253,224,71,0.95), 0 0 22px 6px rgba(253,224,71,0.45); } }
                .rummy-breathe { animation: rummy-breathe 1.8s ease-in-out infinite; }
                .rummy-pulse { animation: rummy-pulse 1.6s ease-in-out infinite; }
            `}</style>

            {/* header */}
            <header className="flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2 shrink-0">
                <button onClick={onBack} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Back"><ArrowLeft size={20} /></button>
                <div className="flex-1 min-w-0">
                    <div className="font-display font-extrabold text-lg leading-tight">Rummy</div>
                    <div className="text-[10px] text-emerald-200/80 font-semibold truncate">Practice game — no real money · {stake} chip{stake > 1 ? 's' : ''}/pt</div>
                </div>
                <ChipBadge chips={chips} />
            </header>

            {/* felt table */}
            <div className="flex-1 min-h-0 px-2 pb-1">
                <div className="relative h-full rounded-[44px] p-[7px] bg-[linear-gradient(160deg,#7a4a26_0%,#4a2812_45%,#2a1508_100%)] shadow-[0_18px_40px_-12px_rgba(0,0,0,0.8),inset_0_2px_0_rgba(255,220,170,0.35)]">
                    <div className="relative h-full rounded-[38px] overflow-hidden"
                        style={{
                            background: 'radial-gradient(ellipse at 50% 42%, #2f9b60 0%, #1d7545 42%, #10502f 75%, #093820 100%)',
                            boxShadow: 'inset 0 0 70px rgba(0,0,0,0.6), inset 0 0 0 2px rgba(0,0,0,0.35)',
                        }}>
                        <div className="absolute inset-0 opacity-[0.07] pointer-events-none"
                            style={{ backgroundImage: 'repeating-linear-gradient(45deg,#fff 0 1px,transparent 1px 4px),repeating-linear-gradient(-45deg,#000 0 1px,transparent 1px 5px)' }} />
                        <div className="absolute inset-[10px] rounded-[30px] border border-[#f3d9a4]/20 pointer-events-none" />
                        <div className="absolute left-1/2 top-[76%] -translate-x-1/2 -translate-y-1/2 text-center pointer-events-none">
                            <div className="font-display font-black tracking-[0.35em] text-[13px] text-[#f3d9a4]/20">SV RUMMY</div>
                        </div>

                        {/* opponents */}
                        {g.players.slice(1).map((p, k) => {
                            const i = k + 1;
                            const out = p.status !== 'active';
                            const count = g.phase === 'deal' ? p.shown : p.hand.filter((c) => !g.hidden.has(c.id)).length;
                            const fan = Math.min(count, 9);
                            const active = g.turn === i && !out && g.phase !== 'deal' && g.phase !== 'over';
                            return (
                                <div key={i} className="absolute flex flex-col items-center w-[92px]" style={SEAT_STYLE[seatNames[k]]}>
                                    <div className="relative h-[34px] w-[84px]">
                                        {Array.from({ length: fan }, (_, f) => {
                                            const a = (f - (fan - 1) / 2) * 8;
                                            return (
                                                <div key={f} className="absolute left-1/2 top-[3px] drop-shadow-[0_2px_2px_rgba(0,0,0,0.45)]"
                                                    style={{ marginLeft: -11, transform: `rotate(${a}deg)`, transformOrigin: '50% 140%', opacity: out ? 0.45 : 1 }}>
                                                    <CardBack w={22} />
                                                </div>
                                            );
                                        })}
                                    </div>
                                    <div ref={(el) => { oppRefs.current[i] = el; }} className={`relative grid place-items-center rounded-full ${active ? 'rummy-breathe' : ''}`} style={{ width: 54, height: 54 }}>
                                        {active && <TimerRing key={g.turnId} secs={TURN_SECS} size={54} />}
                                        <Avatar p={p} size={44} dim={out} />
                                    </div>
                                    <div className="mt-1 px-2 py-0.5 rounded-full bg-black/50 border border-white/10 text-[11px] font-bold max-w-full truncate">{p.name}</div>
                                    <div className={`text-[10px] font-semibold mt-0.5 ${out ? 'text-rose-300' : 'text-emerald-100/80'}`}>
                                        {p.status === 'dropped' ? `Dropped · ${p.penalty}` : p.status === 'wrong' ? 'Wrong show · 80' : active && g.busy ? 'Thinking…' : `${count} cards`}
                                    </div>
                                </div>
                            );
                        })}

                        {/* centre: closed deck + wild + open pile */}
                        <div className="absolute left-1/2 top-[57%] -translate-x-1/2 -translate-y-1/2 flex items-start gap-5">
                            <div className="flex flex-col items-center">
                                <div className="relative" style={{ width: 82, height: 76 }}>
                                    {g.cut && (
                                        <div className="absolute drop-shadow-[0_2px_3px_rgba(0,0,0,0.5)]" style={{ left: 0, top: 22, transform: 'rotate(-90deg)', transformOrigin: '50% 50%' }}>
                                            <PlayingCard card={g.cut} wr={wr} w={38} />
                                        </div>
                                    )}
                                    <button ref={deckRef} data-fx="off" onClick={() => userDraw('closed')} aria-label="Draw from closed deck"
                                        className={`absolute right-0 top-0 rounded-[6px] ${canDraw ? 'rummy-pulse' : ''}`} style={{ width: 54, height: 76 }}>
                                        {[3, 2, 1, 0].map((o) => (
                                            <div key={o} className="absolute" style={{ left: -o * 1.2, top: -o * 1.2, filter: o === 3 ? 'drop-shadow(0 4px 5px rgba(0,0,0,0.55))' : undefined }}>
                                                <CardBack w={54} />
                                            </div>
                                        ))}
                                        <span className="absolute -bottom-2 -right-2 min-w-[22px] h-[18px] px-1 rounded-full bg-black/75 border border-white/20 text-[10px] font-black grid place-items-center">{deckCount}</span>
                                    </button>
                                </div>
                                <span className="mt-2 px-2 py-0.5 rounded-full bg-black/40 text-[9px] font-black tracking-wider text-[#f3d9a4]">
                                    WILD {g.cut?.joker ? 'A' : rankLabel(wr)}
                                </span>
                            </div>
                            <div className="flex flex-col items-center">
                                <button ref={pileRef} data-fx="off" onClick={() => userDraw('open')} aria-label="Draw from open pile"
                                    className={`relative rounded-[6px] ${canDraw && pileTop && !isJoker(pileTop, wr) ? 'rummy-pulse' : ''}`} style={{ width: 54, height: 76 }}>
                                    <div className="absolute inset-0 rounded-[7px] border-2 border-dashed border-white/25" />
                                    {pileUnder && <div className="absolute" style={{ transform: 'rotate(-7deg)', left: -2, top: 1 }}><PlayingCard card={pileUnder} wr={wr} w={54} /></div>}
                                    {pileTop && (
                                        <motion.div key={pileTop.id} initial={{ scale: 1.08 }} animate={{ scale: 1 }} className="absolute inset-0 drop-shadow-[0_4px_5px_rgba(0,0,0,0.5)]" style={{ transform: 'rotate(3deg)' }}>
                                            <PlayingCard card={pileTop} wr={wr} w={54} />
                                        </motion.div>
                                    )}
                                </button>
                                <span className="mt-2 px-2 py-0.5 rounded-full bg-black/40 text-[9px] font-black tracking-wider text-emerald-100/80">OPEN PILE</span>
                            </div>
                        </div>

                        {/* you */}
                        <div className="absolute left-3 bottom-3 flex items-center gap-2">
                            <div className={`relative grid place-items-center rounded-full ${myTurn || (g.turn === 0 && g.phase !== 'deal' && !meOut && g.phase !== 'over') ? 'rummy-breathe' : ''}`} style={{ width: 48, height: 48 }}>
                                {g.turn === 0 && !meOut && (g.phase === 'draw' || g.phase === 'discard') && (
                                    <TimerRing key={g.turnId} secs={TURN_SECS} size={48} offset={turnElapsed} />
                                )}
                                <Avatar p={meP} size={38} dim={meOut} />
                            </div>
                            <div className="leading-tight">
                                <div className="text-[11px] font-bold max-w-[90px] truncate">{meP.name}</div>
                                <div className="text-[10px] text-emerald-100/80">{meOut ? (meP.status === 'dropped' ? 'Dropped' : 'Wrong show') : `${groupsCards.flat().length} cards`}</div>
                            </div>
                        </div>
                        {g.phase !== 'deal' && !meOut && (
                            <div className="absolute right-3 bottom-3 text-right leading-tight">
                                <div className="text-[9px] font-bold tracking-wider text-emerald-100/70">POINTS</div>
                                <div className={`text-lg font-black ${myPts === 0 ? 'text-emerald-300' : myPts > 50 ? 'text-rose-300' : 'text-white'}`}>{myPts}</div>
                            </div>
                        )}
                        {meOut && g.phase !== 'over' && (
                            <button onClick={simulateRest} className="absolute right-3 bottom-3 flex items-center gap-1 px-3 py-1.5 rounded-full bg-black/55 border border-white/20 text-[11px] font-bold">
                                <FastForward size={13} /> Skip to result
                            </button>
                        )}

                        <AnimatePresence>
                            {banner && (
                                <motion.div key={banner.id} initial={{ opacity: 0, y: 10, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -10 }}
                                    className="absolute left-1/2 top-[38%] -translate-x-1/2 pointer-events-none z-10 whitespace-nowrap">
                                    <div className={`px-4 py-2 rounded-2xl font-display font-extrabold text-[15px] border shadow-xl ${banner.tone === 'red' ? 'bg-rose-600/90 border-rose-200/40' : banner.tone === 'plain' ? 'bg-black/70 border-white/15' : 'bg-gradient-to-b from-amber-300 to-amber-500 text-amber-950 border-amber-100/60'}`}>
                                        {banner.text}
                                    </div>
                                </motion.div>
                            )}
                        </AnimatePresence>
                    </div>
                </div>
            </div>

            {/* status */}
            <div className="shrink-0 h-6 px-3 text-center text-[12px] font-semibold text-emerald-50/90 truncate">{status}</div>

            {/* hand */}
            <div className="shrink-0 relative">
                <AnimatePresence>
                    {toast && (
                        <motion.div key={toast.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                            className="absolute left-1/2 -top-9 -translate-x-1/2 z-30 px-3 py-1.5 rounded-full bg-black/80 border border-white/15 text-[11px] font-semibold whitespace-nowrap max-w-[94vw] truncate">
                            {toast.text}
                        </motion.div>
                    )}
                </AnimatePresence>
                <div ref={handRef} className="relative mx-auto" style={{ width: handW, height: L.ch + 16 + 18 }}>
                    {g.myGroups.flat().map((id) => {
                        const c = cmap[id];
                        const it = L.items[id];
                        if (!c || !it) return null;
                        const sel = selected.includes(id);
                        const dragging = drag && drag.id === id;
                        const hidden = g.hidden.has(id);
                        const glow = id === g.lastDrawnId;
                        return (
                            <motion.div key={id} data-rcard={id} className="absolute left-0 top-0 touch-none cursor-pointer"
                                style={{ zIndex: dragging ? 60 : it.order + 1, width: L.cw }}
                                initial={false}
                                animate={{
                                    x: it.x + (dragging ? drag.dx : 0),
                                    y: 16 + (sel ? -14 : 0) + (dragging ? drag.dy : 0),
                                    opacity: hidden ? 0 : 1,
                                    scale: dragging ? 1.07 : 1,
                                }}
                                transition={dragging ? { duration: 0 } : { type: 'spring', stiffness: 520, damping: 38, opacity: { duration: 0.12 } }}
                                onPointerDown={(e) => onCardDown(e, id)}>
                                <div style={{
                                    borderRadius: L.cw * 0.1,
                                    boxShadow: sel ? '0 0 0 2px #facc15, 0 10px 18px rgba(0,0,0,0.5)'
                                        : glow ? '0 0 0 2px rgba(125,211,252,0.9), 0 4px 10px rgba(0,0,0,0.4)'
                                            : '0 3px 8px rgba(0,0,0,0.4)',
                                }}>
                                    <PlayingCard card={c} wr={wr} w={L.cw} />
                                </div>
                            </motion.div>
                        );
                    })}
                    {g.phase !== 'deal' && g.myGroups.map((gr, gi) => {
                        if (gr.length < 2 || !L.spans[gi]) return null;
                        const k = classify(gr.map((id) => cmap[id]).filter(Boolean), wr);
                        const sp = L.spans[gi];
                        const wdt = sp.x1 - sp.x0;
                        return (
                            <div key={`lbl${gi}`} className="absolute flex justify-center pointer-events-none" style={{ left: sp.x0, width: wdt, top: L.ch + 18 }}>
                                <span className={`px-1.5 py-[1px] rounded-full text-[9px] font-black whitespace-nowrap shadow ${LABEL[k].cls}`}>
                                    {wdt >= 86 ? LABEL[k].long : LABEL[k].short}
                                </span>
                            </div>
                        );
                    })}
                </div>
            </div>

            {/* actions */}
            <div className="shrink-0 flex items-center gap-1.5 px-2 pt-1.5 pb-[max(env(safe-area-inset-bottom),10px)]">
                <ToolBtn icon={ArrowDownUp} label="Sort" onClick={sortHand} disabled={g.phase === 'deal'} />
                <ToolBtn icon={Layers} label="Group" onClick={groupSelected} disabled={selected.length < 2} />
                <ToolBtn icon={ChevronLeft} label="Move" onClick={() => moveSel(-1)} disabled={selected.length !== 1} />
                <ToolBtn icon={ChevronRight} label="Move" onClick={() => moveSel(1)} disabled={selected.length !== 1} />
                <div className="flex-1" />
                {g.turn === 0 && g.phase === 'draw' && !meOut && (
                    <ActionBtn tone="rose" disabled={!canDraw} onClick={() => setModal({ type: 'drop' })}>Drop</ActionBtn>
                )}
                {g.turn === 0 && g.phase === 'discard' && !meOut && (
                    <>
                        <ActionBtn tone="amber" disabled={!canDiscard || selected.length !== 1} onClick={() => userDiscard(selected[0])}>Discard</ActionBtn>
                        <ActionBtn tone="emerald" disabled={!canDiscard} pulse={!!readyId} onClick={openDeclare}>Declare</ActionBtn>
                    </>
                )}
            </div>

            {/* flying cards */}
            <div className="fixed inset-0 pointer-events-none z-40">
                {flights.map((f) => (
                    <motion.div key={f.id} className="absolute left-0 top-0 drop-shadow-[0_8px_10px_rgba(0,0,0,0.45)]" style={{ width: f.w }}
                        initial={{ x: f.from.x - f.w / 2, y: f.from.y - f.w * 0.7, rotate: -10, scale: 0.92 }}
                        animate={{ x: f.to.x - f.w / 2, y: f.to.y - f.w * 0.7, rotate: 0, scale: 1 }}
                        transition={{ duration: f.dur, ease: [0.22, 0.9, 0.3, 1] }}
                        onAnimationComplete={f.finish}>
                        {f.faceUp && f.card ? <PlayingCard card={f.card} wr={wr} w={f.w} /> : <CardBack w={f.w} />}
                    </motion.div>
                ))}
            </div>

            {/* modals */}
            <AnimatePresence>
                {modal && (
                    <motion.div key={modal.type} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                        className="fixed inset-0 z-50 grid place-items-center bg-black/60 backdrop-blur-sm px-4">
                        <motion.div initial={{ scale: 0.92, y: 12 }} animate={{ scale: 1, y: 0 }}
                            className="w-full max-w-sm rounded-3xl p-5 bg-gradient-to-b from-[#16452f] to-[#0a2618] border border-[#f3d9a4]/25 shadow-2xl">
                            {modal.type === 'declare' && (() => {
                                const gs = myGroupCards(g, modal.finishId);
                                const chk = checkDeclaration(gs, wr);
                                const fin = cmap[modal.finishId];
                                return (
                                    <>
                                        <div className="font-display font-extrabold text-xl">Declare your hand?</div>
                                        <div className="mt-1 text-[12px] text-emerald-100/80 flex items-center gap-2">
                                            Finish card {fin && <span className="inline-block align-middle"><PlayingCard card={fin} wr={wr} w={20} /></span>} goes to the pile.
                                        </div>
                                        <div className="mt-3 rounded-2xl bg-black/25 p-2"><MiniGroups groups={gs} wr={wr} w={26} /></div>
                                        <div className={`mt-3 text-[13px] font-bold ${chk.valid ? 'text-emerald-300' : 'text-rose-300'}`}>
                                            {chk.valid ? 'Your groups look valid ✓' : `${chk.reason} Declaring now costs 80 points.`}
                                        </div>
                                        <div className="mt-4 flex gap-2">
                                            <button onClick={() => setModal(null)} className="flex-1 py-3 rounded-2xl bg-white/10 border border-white/15 font-bold">Cancel</button>
                                            <button onClick={() => { setModal(null); finishDeclare(roundRef.current, 0, modal.finishId, gs); }}
                                                className="flex-1 py-3 rounded-2xl font-extrabold text-emerald-950 bg-gradient-to-b from-emerald-300 to-emerald-500 shadow-lg">Declare</button>
                                        </div>
                                    </>
                                );
                            })()}
                            {modal.type === 'drop' && (
                                <>
                                    <div className="font-display font-extrabold text-xl">Drop this hand?</div>
                                    <div className="mt-2 text-[13px] text-emerald-100/85">
                                        {meP.turns === 0 ? 'First drop' : 'Middle drop'}: you lose <b>{meP.turns === 0 ? 20 : 40} points</b> ({(meP.turns === 0 ? 20 : 40) * stake} chips) and sit out the rest of this round.
                                    </div>
                                    <div className="mt-4 flex gap-2">
                                        <button onClick={() => setModal(null)} className="flex-1 py-3 rounded-2xl bg-white/10 border border-white/15 font-bold">Keep playing</button>
                                        <button onClick={userDrop} className="flex-1 py-3 rounded-2xl font-extrabold bg-gradient-to-b from-rose-400 to-rose-600 shadow-lg">Drop</button>
                                    </div>
                                </>
                            )}
                            {modal.type === 'leave' && (
                                <>
                                    <div className="font-display font-extrabold text-xl">Leave the table?</div>
                                    <div className="mt-2 text-[13px] text-emerald-100/85">
                                        Leaving now counts as a drop for this round ({(meP.status === 'active' ? (meP.turns === 0 ? 20 : 40) : meP.penalty) * stake} practice chips).
                                    </div>
                                    <div className="mt-4 flex gap-2">
                                        <button onClick={() => setModal(null)} className="flex-1 py-3 rounded-2xl bg-white/10 border border-white/15 font-bold">Stay</button>
                                        <button onClick={() => { setModal(null); leaveTable(true); }} className="flex-1 py-3 rounded-2xl font-extrabold bg-gradient-to-b from-rose-400 to-rose-600 shadow-lg">Leave</button>
                                    </div>
                                </>
                            )}
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* round summary */}
            <AnimatePresence>
                {summary && (
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm">
                        <motion.div initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 26 }}
                            className="w-full max-w-md max-h-[92vh] overflow-y-auto no-scrollbar rounded-t-3xl sm:rounded-3xl bg-gradient-to-b from-[#1a4d34] to-[#071c12] border border-[#f3d9a4]/25 shadow-2xl px-4 pt-5 pb-[max(env(safe-area-inset-bottom),16px)]">
                            <div className="text-center">
                                <div className="mx-auto w-14 h-14 rounded-full grid place-items-center bg-gradient-to-b from-amber-200 to-amber-500 shadow-[0_6px_18px_rgba(245,158,11,0.45)]">
                                    <Trophy size={28} className="text-amber-900" />
                                </div>
                                <div className="mt-2 font-display font-extrabold text-2xl">
                                    {summary.wi === 0 ? 'You won the round! 🎉' : `${summary.rows[summary.wi].name} won the round`}
                                </div>
                                <div className="text-[12px] text-emerald-100/75 mt-0.5">
                                    {summary.how === 'declare' ? 'Valid declaration' : summary.how === 'last' ? 'Everyone else is out' : 'Deck limit reached — lowest points wins'}
                                    {' · '}Wild {summary.cut?.joker ? 'A' : rankLabel(summary.wr)}
                                </div>
                                <div className={`mt-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-full font-black text-sm ${summary.rows[0].chips >= 0 ? 'bg-emerald-400/20 text-emerald-200' : 'bg-rose-500/20 text-rose-200'}`}>
                                    <Coins size={14} /> {summary.rows[0].chips >= 0 ? '+' : ''}{summary.rows[0].chips.toLocaleString('en-IN')} chips
                                </div>
                            </div>
                            <div className="mt-4 rounded-2xl bg-black/25 border border-white/10 overflow-hidden">
                                <div className="grid grid-cols-[1fr_auto_auto] gap-x-3 px-3 py-2 text-[10px] font-black tracking-wider text-emerald-100/60 border-b border-white/10">
                                    <span>PLAYER</span><span className="text-right">POINTS</span><span className="text-right w-14">CHIPS</span>
                                </div>
                                {summary.rows.map((r, i) => (
                                    <div key={i} className={`px-3 py-2 border-b border-white/5 last:border-0 ${i === summary.wi ? 'bg-amber-300/10' : ''}`}>
                                        <div className="grid grid-cols-[1fr_auto_auto] gap-x-3 items-center">
                                            <div className="flex items-center gap-2 min-w-0">
                                                <Avatar p={r} size={28} />
                                                <div className="min-w-0">
                                                    <div className="text-[13px] font-bold truncate">{r.name}{r.isMe && r.name !== 'You' ? ' (you)' : ''}</div>
                                                    <div className={`text-[10px] font-semibold ${r.status === 'winner' ? 'text-amber-300' : r.status === 'lost' ? 'text-emerald-100/60' : 'text-rose-300'}`}>
                                                        {r.status === 'winner' ? 'Winner' : r.status === 'dropped' ? (r.pts === 20 ? 'First drop' : 'Middle drop') : r.status === 'wrong' ? 'Wrong show' : 'Lost'}
                                                    </div>
                                                </div>
                                            </div>
                                            <span className="text-right font-black text-[14px]">{r.pts}</span>
                                            <span className={`text-right w-14 font-black text-[13px] ${r.chips >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>{r.chips >= 0 ? '+' : ''}{r.chips}</span>
                                        </div>
                                        <MiniGroups groups={r.groups} wr={summary.wr} w={22} />
                                    </div>
                                ))}
                            </div>
                            <div className="mt-4 flex gap-2">
                                <button onClick={() => leaveTable(false)} className="flex-1 py-3 rounded-2xl bg-white/10 border border-white/15 font-bold">Leave table</button>
                                <button onClick={nextRound} className="flex-[1.4] btn-primary justify-center"
                                    style={{ background: 'linear-gradient(180deg,#fcd34d,#f59e0b 55%,#b45309)', color: '#3b1d00' }}>
                                    {chips < 80 * stake ? 'Refill & play' : 'Next round'}
                                </button>
                            </div>
                            <div className="mt-2 text-center text-[10px] text-emerald-100/50">Practice game — no real money</div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}

function ChipBadge({ chips }) {
    return (
        <div className="flex items-center gap-1.5 pl-1.5 pr-3 py-1 rounded-full bg-black/35 border border-amber-200/25 shadow-inner">
            <span className="w-6 h-6 rounded-full grid place-items-center bg-gradient-to-b from-amber-200 to-amber-500 border border-amber-100/70"><Coins size={13} className="text-amber-900" /></span>
            <span className="font-black text-[13px] text-amber-100 tabular-nums">{chips.toLocaleString('en-IN')}</span>
        </div>
    );
}

function ToolBtn({ icon, label, onClick, disabled }) {
    return (
        <button onClick={onClick} disabled={disabled}
            className={`w-[44px] h-[46px] shrink-0 rounded-xl flex flex-col items-center justify-center gap-0.5 border transition-opacity ${disabled ? 'opacity-40 bg-white/5 border-white/10' : 'bg-white/12 border-white/20 bg-white/10 active:scale-95'}`}>
            {React.createElement(icon, { size: 16 })}
            <span className="text-[9px] font-bold leading-none">{label}</span>
        </button>
    );
}

function ActionBtn({ children, tone, onClick, disabled, pulse }) {
    const bg = {
        rose: 'from-rose-400 to-rose-600 text-white',
        amber: 'from-amber-300 to-amber-500 text-amber-950',
        emerald: 'from-emerald-300 to-emerald-500 text-emerald-950',
    }[tone];
    return (
        <button onClick={onClick} disabled={disabled}
            className={`h-[46px] px-3.5 shrink-0 rounded-xl font-extrabold text-[13px] bg-gradient-to-b ${bg} shadow-[0_4px_0_rgba(0,0,0,0.3),inset_0_1px_0_rgba(255,255,255,0.5)] transition ${disabled ? 'opacity-40' : 'active:translate-y-[2px]'} ${pulse && !disabled ? 'rummy-pulse' : ''}`}>
            {children}
        </button>
    );
}

// ── lobby ───────────────────────────────────────────────────────
const HERO = [
    { id: 'h1', r: 1, s: 'S' }, { id: 'h2', r: 13, s: 'H' }, { id: 'h3', r: 0, s: 'X', joker: true }, { id: 'h4', r: 12, s: 'D' }, { id: 'h5', r: 7, s: 'C' },
];

export default function Rummy() {
    const navigate = useNavigate();
    const ctx = useContext(AppContext) || {};
    const user = ctx.user || null;
    const [chips, setChipsState] = useState(readChips);
    const setChips = useCallback((v) => {
        setChipsState((prev) => {
            const next = Math.max(0, Math.round(typeof v === 'function' ? v(prev) : v));
            try { localStorage.setItem(CHIP_KEY, String(next)); } catch { /* ignore */ }
            return next;
        });
    }, []);
    const [players, setPlayers] = useState(2);
    const [stake, setStake] = useState(1);
    const [table, setTable] = useState(null);
    const [rules, setRules] = useState(false);
    const me = { name: user?.name ? String(user.name).split(' ')[0].slice(0, 12) : 'You', avatar: avatarOf(user) };

    if (table) {
        return (
            <>
                <CardDefs />
                <RummyTable key={table.key} config={table} chips={chips} setChips={setChips} me={me}
                    onLeave={() => setTable(null)} onExit={() => navigate('/')} />
            </>
        );
    }

    const canSit = chips >= 80 * stake;
    return (
        <div className="fixed inset-0 flex flex-col text-white select-none bg-[radial-gradient(ellipse_at_top,#23704a_0%,#0d3b26_45%,#04140c_100%)]">
            <CardDefs />
            <header className="flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2 shrink-0">
                <button onClick={() => navigate('/')} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Back"><ArrowLeft size={20} /></button>
                <div className="flex-1 font-display font-extrabold text-lg">Rummy</div>
                <ChipBadge chips={chips} />
            </header>
            <div className="flex-1 overflow-y-auto no-scrollbar px-4 pb-[max(env(safe-area-inset-bottom),16px)]">
                <div className="max-w-md mx-auto">
                    {/* hero */}
                    <div className="relative h-[170px] mt-2">
                        <div className="absolute inset-x-6 bottom-3 h-10 rounded-[50%] bg-black/40 blur-xl" />
                        {HERO.map((c, i) => {
                            const a = (i - 2) * 13;
                            return (
                                <motion.div key={c.id} className="absolute left-1/2 top-4 drop-shadow-[0_10px_14px_rgba(0,0,0,0.5)]"
                                    initial={{ rotate: 0, y: 30, opacity: 0 }}
                                    animate={{ rotate: a, y: Math.abs(i - 2) * 7, opacity: 1 }}
                                    transition={{ delay: 0.08 * i, type: 'spring', stiffness: 160, damping: 16 }}
                                    style={{ marginLeft: -40, transformOrigin: '50% 160%' }}>
                                    <PlayingCard card={c} wr={7} w={80} />
                                </motion.div>
                            );
                        })}
                    </div>
                    <div className="text-center">
                        <div className="font-display font-black text-3xl tracking-tight">Indian Rummy</div>
                        <div className="text-[13px] text-emerald-100/75">13 cards · 2 decks + jokers · Points rummy</div>
                        <div className="mt-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-300/15 border border-amber-200/30 text-amber-100 text-[11px] font-bold">
                            <Info size={12} /> Practice game — no real money
                        </div>
                    </div>

                    <div className="mt-5 rounded-3xl p-4 bg-black/25 border border-white/10 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
                        <div className="flex items-center gap-1.5 text-[11px] font-black tracking-wider text-emerald-100/70"><Users size={13} /> PLAYERS</div>
                        <div className="mt-2 grid grid-cols-3 gap-2">
                            {[2, 3, 4].map((k) => (
                                <button key={k} onClick={() => setPlayers(k)}
                                    className={`py-2.5 rounded-2xl border font-extrabold transition ${players === k ? 'bg-gradient-to-b from-amber-300 to-amber-500 text-amber-950 border-amber-100/70 shadow-lg' : 'bg-white/5 border-white/15'}`}>
                                    <div className="text-lg leading-none">{k}</div>
                                    <div className="text-[10px] font-bold opacity-75 mt-0.5">You + {k - 1} bot{k > 2 ? 's' : ''}</div>
                                </button>
                            ))}
                        </div>
                        <div className="mt-4 flex items-center gap-1.5 text-[11px] font-black tracking-wider text-emerald-100/70"><Coins size={13} /> CHIPS PER POINT</div>
                        <div className="mt-2 grid grid-cols-3 gap-2">
                            {STAKES.map((s) => {
                                const ok = chips >= 80 * s;
                                return (
                                    <button key={s} onClick={() => ok && setStake(s)} disabled={!ok}
                                        className={`py-2.5 rounded-2xl border font-extrabold transition ${stake === s ? 'bg-gradient-to-b from-emerald-300 to-emerald-500 text-emerald-950 border-emerald-100/70 shadow-lg' : 'bg-white/5 border-white/15'} ${ok ? '' : 'opacity-40'}`}>
                                        <div className="text-lg leading-none">{s}</div>
                                        <div className="text-[10px] font-bold opacity-75 mt-0.5">min {80 * s}</div>
                                    </button>
                                );
                            })}
                        </div>
                        <button onClick={() => { if (!canSit) return; playSound('coin', { shakeScreen: false }); setTable({ players, stake, key: Date.now() }); }}
                            disabled={!canSit}
                            className="btn-primary w-full mt-5 justify-center"
                            style={{ background: 'linear-gradient(180deg,#fcd34d,#f59e0b 55%,#b45309)', color: '#3b1d00', opacity: canSit ? 1 : 0.5 }}>
                            Take a seat
                        </button>
                        {chips < 80 && (
                            <button onClick={() => setChips(START_CHIPS)} className="w-full mt-2 py-2.5 rounded-2xl bg-white/10 border border-white/15 font-bold text-[13px]">
                                Refill 1,000 practice chips
                            </button>
                        )}
                    </div>

                    <button onClick={() => setRules((r) => !r)} className="mt-4 w-full flex items-center justify-between px-4 py-3 rounded-2xl bg-black/20 border border-white/10 font-bold text-[13px]">
                        How to play <ChevronRight size={16} className={`transition-transform ${rules ? 'rotate-90' : ''}`} />
                    </button>
                    {rules && (
                        <ul className="mt-2 px-4 py-3 rounded-2xl bg-black/20 border border-white/10 text-[12px] text-emerald-50/85 space-y-1.5 list-disc list-inside">
                            <li>Everyone gets 13 cards. On your turn pick one card (closed deck or open pile), then discard one.</li>
                            <li>Make a <b>pure sequence</b> (3+ cards in a row, same suit, no jokers) and at least one more sequence. Other cards go into sets (same rank, different suits) or sequences.</li>
                            <li>A random <b>wild joker</b> rank is chosen each deal (marked with a gold J). Printed jokers are wild too.</li>
                            <li>Tap cards to select, use Group / Sort, or drag cards to rearrange. Drag a card onto the open pile to discard.</li>
                            <li>When every card is in a valid group, select your last card and Declare. A wrong declaration costs 80 points.</li>
                            <li>Losers pay their ungrouped card points (A, K, Q, J = 10, jokers 0, max 80). Drop early for 20 or later for 40.</li>
                        </ul>
                    )}
                    <div className="h-6" />
                </div>
            </div>
        </div>
    );
}
