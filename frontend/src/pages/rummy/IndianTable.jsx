import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Layers, ArrowDownUp, ChevronLeft, ChevronRight, FastForward, BookOpen, X, HelpCircle, Wand2 } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

import { reportGame } from '../../utils/rewards';
import { rsfx } from './sfx';
import {
    buildDeck, shuffle, isJoker, checkDeclaration, groupsDeadwood, orderGroup, sortGroups,
    deadwoodInfo, discardOptions, botDrawChoice, botAfterDraw, rankLabel, meldedIds, SUITS, autoArrange, groupKind, declareProgress,
} from './engine';
import { thinkDraw, thinkAfterDraw } from './botThink';
import { PlayingCard, CardBack } from './Cards';
import { adaptiveSkill } from '../../utils/difficulty';
import {
    LandscapeStage, FlightLayer, FxLayer, TimerRing, TurnClock, Avatar, HandFan, MiniGroups, ChipBadge, BountyPill, HowToCard, RoundEndCard, CoachBar,
} from './common';
import {
    useStage, useGeom, inRect, useFlights, useFx, handLayout, reorderDrop, useCardDrag, sleep, useElSize, readSeen, markSeen, usePauseOnHide,
    meldFrame,
} from './stage';

// ── 13-Card (Indian points) Rummy table, landscape ──────────────
const TURN_SECS = 60;
const SEEN_KEY = 'sv_seen_rummy13';
const quiet = { haptic: false, shakeScreen: false };
const tickSound = () => rsfx('tick', quiet);
const MAX_TURNS = 400;
const BOT_POOL = [
    { name: 'Arjun', avatar: 'a4', color: '#f59e0b' },
    { name: 'Meera', avatar: 'a9', color: '#22d3ee' },
    { name: 'Kabir', avatar: 'a6', color: '#f472b6' },
    { name: 'Isha', avatar: 'a11', color: '#a78bfa' },
    { name: 'Rohan', avatar: 'a5', color: '#60a5fa' },
    { name: 'Zara', avatar: 'a12', color: '#fb923c' },
];
const LABEL = {
    pure: { long: 'Pure sequence ✓', short: 'Pure seq ✓', cls: 'bg-emerald-400/90 text-emerald-950' },
    seq: { long: 'Sequence', short: 'Sequence', cls: 'bg-sky-400/90 text-sky-950' },
    set: { long: 'Set', short: 'Set', cls: 'bg-amber-300/90 text-amber-950' },
    invalid: { long: 'Not a meld', short: 'Not a meld', cls: 'bg-black/55 text-rose-200 border border-rose-300/30' },
    almostSeq: { long: '1 card to sequence', short: '+1 → seq', cls: 'bg-sky-950/80 text-sky-200 border border-sky-300/40' },
    almostSet: { long: '1 card to set', short: '+1 → set', cls: 'bg-amber-950/80 text-amber-200 border border-amber-300/40' },
    loose: { long: 'Loose', short: 'Loose', cls: 'bg-black/45 text-white/70 border border-white/15' },
};


export default function IndianTable(props) {
    return (
        <LandscapeStage>
            <IndianTableInner {...props} />
        </LandscapeStage>
    );
}

function IndianTableInner({ config, chips, setChips, onLeave, onExit, me, onRoundEnd }) {
    const n = config.players;
    const tier = config.tier;
    const stake = tier.stake;
    const { H } = useStage();
    const geom = useGeom();
    const center = geom.center;
    const G = useRef(null);
    const [, setTick] = useState(0);
    const rerender = useCallback(() => setTick((t) => t + 1), []);
    const { flights, fly, clearFlights } = useFlights();
    const [selected, setSelected] = useState([]);
    const [modal, setModal] = useState(null);
    const [summary, setSummary] = useState(null);
    const [toast, setToast] = useState(null);
    const [banner, setBanner] = useState(null);
    const [handEl, setHandEl] = useState(null);
    const handSize = useElSize(handEl);
    const handElRef = useRef(null);
    useEffect(() => { handElRef.current = handEl; }, [handEl]);
    const { fx, burst, clearFx } = useFx();
    const [howto, setHowto] = useState(() => !readSeen(SEEN_KEY));
    const [smartNext, setSmartNext] = useState(true);
    const meRef = useRef(null);
    const BONUS = 30 * stake;
    const cw = Math.round(Math.max(48, Math.min(96, H * 0.215))); // bigger cards
    const LIFT = 14;
    const deckRef = useRef(null);
    const pileRef = useRef(null);
    const oppRefs = useRef([]);
    const roundRef = useRef(0);
    const alive = useRef(true);
    const toastT = useRef(null);
    const dealerRef = useRef(Math.floor(Math.random() * n));
    const seatsRef = useRef(null);
    const readyRef = useRef(null);
    if (!seatsRef.current) {
        const bots = shuffle(BOT_POOL).slice(0, n - 1).map((b) => ({ ...b, isBot: true, skill: 0.62 + adaptiveSkill('/rummy') * 0.26 + Math.random() * 0.1, level: 1 + Math.floor(Math.random() * 18) }));
        seatsRef.current = [{ name: me.name, avatar: me.avatar, color: '#facc15', isBot: false, level: me.level }, ...bots];
    }

    const stale = (rid) => !alive.current || rid !== roundRef.current;
    const isBounty = (c) => { const b = G.current && G.current.bounty; return !!(b && c && !c.joker && c.r === b.r && c.s === b.s); };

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
        if (pi === 0) { g.myGroups = g.autoOn !== false ? autoArrange(g.players[0].hand, g.wr) : [...g.myGroups, [card.id]]; g.lastDrawnId = card.id; }
        g.phase = 'discard';
        return card;
    };
    const applyDiscard = (g, pi, id) => {
        const p = g.players[pi];
        const idx = p.hand.findIndex((c) => c.id === id);
        if (idx < 0) return null;
        const [card] = p.hand.splice(idx, 1);
        if (pi === 0) { g.myGroups = g.autoOn !== false ? autoArrange(p.hand, g.wr) : g.myGroups.map((gr) => gr.filter((x) => x !== id)).filter((gr) => gr.length); g.lastDrawnId = null; }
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
            return { name: p.name, avatar: p.avatar, color: p.color, level: p.level, isMe: i === 0, status, pts, groups, reason: p.wrongReason };
        });
        const pot = rows.reduce((t, r) => t + r.pts, 0);
        rows.forEach((r, i) => { r.chips = i === wi ? pot * stake : -r.pts * stake; });
        // bounty twist: the bounty card sitting in a counted meld when the round ends
        rows.forEach((r) => {
            if (!r.groups || r.status === 'dropped' || r.status === 'wrong') return;
            const ok = meldedIds(r.groups, wr);
            r.bounty = r.groups.flat().some((c) => ok.has(c.id) && isBounty(c));
        });
        const bountyWon = rows[0].bounty ? BONUS : 0;
        let levelsGained = 0;
        if (!g.settled) {
            g.settled = true;
            setChips((c) => c + rows[0].chips + bountyWon);
            const res = onRoundEnd({ won: wi === 0, xp: wi === 0 ? 60 : 20, trophies: wi === 0 ? tier.trophies : 0 }) || {};
            levelsGained = res.levelsGained || 0;
            reportGame(wi === 0 ? 'win' : 'lose', { bonus: bountyWon ? 10 : 0 });
        }
        setSelected([]);
        setModal(null);
        setSummary({ rows, wi, how, wr, cut: g.cut, pot, levelsGained, xp: wi === 0 ? 60 : 20, trophies: wi === 0 ? tier.trophies : 0, bountyWon, delta: rows[0].chips + bountyWon });
        rsfx(wi === 0 ? 'win' : 'lose');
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
        else rsfx('turn', { shakeScreen: false });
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
        rsfx('place', { shakeScreen: false, haptic: pi === 0 });
        await fly(from, center(pileRef.current), card, true, 0.34, 46);
        if (stale(rid)) return;
        g.hidden.delete(card.id);
        const chk = checkDeclaration(groups, g.wr);
        p.declared = groups;
        if (chk.valid) {
            rsfx('combo');
            burst(center(pi === 0 ? meRef.current : oppRefs.current[pi]), { n: pi === 0 ? 26 : 12, spread: pi === 0 ? 110 : 60 });
            showBanner(pi === 0 ? 'Valid declaration!' : `${p.name} declared!`, 'gold');
            rerender();
            await sleep(1200);
            if (stale(rid)) return;
            endRound(rid, pi, 'declare');
        } else {
            p.status = 'wrong';
            p.penalty = 80;
            p.wrongReason = chk.reason;
            rsfx('error');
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
        // the bot 'thinks' on a background thread while its pause plays out — no freeze
        const [choice] = await Promise.all([
            thinkDraw(p.hand, g.wr, g.open[g.open.length - 1], p.turns, p.skill),
            sleep((850 + Math.random() * 700) * speed()),
        ]);
        if (stale(rid)) return;
        if (choice === 'drop') {
            applyDrop(g, pi);
            showBanner(`${p.name} dropped`, 'plain');
            rsfx('tap', { haptic: false, shakeScreen: false });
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
        rsfx('pop', { haptic: false, shakeScreen: false });
        await fly(from, center(oppRefs.current[pi]), card, choice === 'open', 0.36 * Math.max(speed(), 0.6), 38);
        if (stale(rid)) return;
        g.hidden.delete(card.id);
        rerender();
        const [act] = await Promise.all([
            thinkAfterDraw(p.hand, g.wr, g.drawnOpenId, p.skill),
            sleep((500 + Math.random() * 500) * speed()),
        ]);
        if (stale(rid)) return;
        if (act.declare) { finishDeclare(rid, pi, act.declare.finishId, act.declare.groups); return; }
        const from2 = center(oppRefs.current[pi]);
        const dc = applyDiscard(g, pi, act.discard);
        g.hidden.add(dc.id);
        rerender();
        rsfx('place', { haptic: false, shakeScreen: false });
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
        clearFlights();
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
        clearFlights();
        const deck = buildDeck();
        const cut = deck.pop();
        const wr = cut.joker ? 1 : cut.r;
        dealerRef.current = (dealerRef.current + 1) % n;
        clearFx();
        const players = seatsRef.current.map((s) => ({ ...s, hand: [], shown: 0, status: 'active', turns: 0, penalty: 0, declared: null, wrongReason: '' }));
        const bRanks = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].filter((r) => r !== wr);
        const g = {
            bounty: { r: bRanks[Math.floor(Math.random() * bRanks.length)], s: SUITS[Math.floor(Math.random() * 4)] },
            players, deck, open: [], cut, wr, turn: dealerRef.current, phase: 'deal', busy: true, hidden: new Set(),
            myGroups: [], turnId: 0, turnStart: 0, drawnOpenId: null, lastDrawnId: null, totalTurns: 0, settled: false,
        };
        G.current = g;
        rsfx('deal', { haptic: false });
        rerender();
        await sleep(450);
        if (stale(rid)) return;
        rsfx('draw', { shakeScreen: false });
        let last = Promise.resolve();
        for (let k = 0; k < 13; k++) {
            for (let j = 1; j <= n; j++) {
                const pi = (g.turn + j) % n;
                const p = g.players[pi];
                const card = g.deck.pop();
                p.hand.push(card);
                const to = pi === 0 ? center(handElRef.current) : center(oppRefs.current[pi]);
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
        g.autoOn = true;
        g.myGroups = autoArrange(g.players[0].hand, wr);
        rsfx('mark', { haptic: false, shakeScreen: false });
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
        startRound();
        const rounds = roundRef;
        return () => {
            alive.current = false;
            rounds.current++;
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
            if (isJoker(top, g.wr)) { showToast("Jokers can't be picked from the open pile"); rsfx('error', { shakeScreen: false }); return; }
        }
        const rid = roundRef.current;
        g.busy = true;
        const from = center(src === 'open' ? pileRef.current : deckRef.current);
        const card = applyDraw(g, 0, src);
        if (!card) { endRound(rid, null, 'limit'); return; }
        g.hidden.add(card.id);
        rerender();
        rsfx('pop', { shakeScreen: false });
        const L = handLayout(g.myGroups, handSize.w || 400, cw);
        const hr = geom.rect(handElRef.current);
        const it = L.items[card.id];
        const to = hr && it ? { x: hr.left + it.x + L.cw / 2, y: hr.top + LIFT + L.ch / 2 } : center(handElRef.current);
        await fly(from, to, card, true, 0.38, L.cw);
        if (stale(rid)) return;
        g.hidden.delete(card.id);
        g.busy = false;
        rerender();
    };

    const userDiscard = async (id) => {
        const g = G.current;
        if (!canDiscardNow() || !id) return;
        if (id === g.drawnOpenId) { showToast("You can't discard the card you just picked from the open pile"); rsfx('error', { shakeScreen: false }); return; }
        const rid = roundRef.current;
        g.busy = true;
        const from = center(document.querySelector(`[data-rcard="${id}"]`));
        const card = applyDiscard(g, 0, id);
        if (!card) { g.busy = false; return; }
        g.hidden.add(id);
        setSelected([]);
        rerender();
        rsfx('place', { shakeScreen: false });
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
        rsfx('tap', { shakeScreen: false });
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
        if (!g || summary || howto || g.turn !== 0 || g.players[0].status !== 'active' || g.busy || !['draw', 'discard'].includes(g.phase)) return undefined;
        const left = Math.max(0, TURN_SECS * 1000 - (Date.now() - g.turnStart));
        const t = setTimeout(autoPlay, left);
        return () => clearTimeout(t);
    });

    // the how-to card and the app being in the background both pause your clock
    const pauseClock = (ms) => {
        const g = G.current;
        if (!g || g.turn !== 0 || !['draw', 'discard'].includes(g.phase)) return;
        g.turnStart += ms;
        rerender();
    };
    usePauseOnHide(pauseClock);
    const howtoAt = useRef(0);
    const openHowto = () => { howtoAt.current = Date.now(); setHowto(true); };
    const closeHowto = () => {
        markSeen(SEEN_KEY);
        setHowto(false);
        if (howtoAt.current) { pauseClock(Date.now() - howtoAt.current); howtoAt.current = 0; }
    };
    useEffect(() => { if (howto && !howtoAt.current) howtoAt.current = Date.now(); }, [howto]);

    // ── arranging cards ─────────────────────────────────────────
    const toggleSelect = (id) => {
        setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
        rsfx('tap', { haptic: false, shakeScreen: false });
    };
    const sortHand = () => {
        const g = G.current;
        if (!g || g.phase === 'deal') return;
        if (g.autoOn !== false && smartNext) {
            // already auto: second tap shows the plain suit sort (and pauses auto)
            g.autoOn = false;
            g.myGroups = sortGroups(g.players[0].hand, g.wr);
            showToast('Sorted by suit · tap ✨ again to auto-arrange');
        } else {
            g.autoOn = true;
            g.myGroups = autoArrange(g.players[0].hand, g.wr);
            showToast('Auto-arrange on: melds grouped for you');
        }
        setSmartNext((v) => !v);
        setSelected([]);
        rsfx('mark', { shakeScreen: false });
        rerender();
    };
    const pauseAuto = (g) => { if (g.autoOn !== false) { g.autoOn = false; showToast('Auto-arrange paused · tap ✨ to turn it back on'); } };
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
        pauseAuto(g);
        g.myGroups = rest.filter((gr) => gr.length);
        setSelected([]);
        rsfx('mark', { shakeScreen: false });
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
        pauseAuto(g);
        g.myGroups = groups.filter((gr) => gr.length);
        rsfx('move', { haptic: false, shakeScreen: false });
        rerender();
    };

    const dropCardAt = (id, p) => {
        const g = G.current;
        if (inRect(p, geom.rect(pileRef.current), 26)) {
            if (canDiscardNow()) { userDiscard(id); return; }
            showToast(g.turn === 0 && g.phase === 'draw' ? 'Pick a card first, then discard' : 'Wait for your turn to discard');
        }
        const hr = geom.rect(handElRef.current);
        if (!hr) return;
        const L = handLayout(g.myGroups, handSize.w || 400, cw);
        const next = reorderDrop(g.myGroups, id, p.x - hr.left, L);
        if (JSON.stringify(next) !== JSON.stringify(g.myGroups)) pauseAuto(g);
        g.myGroups = next;
        rsfx('move', { haptic: false, shakeScreen: false });
        rerender();
    };
    const { drag, onCardDown } = useCardDrag({
        enabled: (id) => { const g = G.current; return !!g && g.phase !== 'deal' && !summary && !g.hidden.has(id); },
        onTap: toggleSelect,
        onDrop: dropCardAt,
    });

    const openDeclare = () => {
        const g = G.current;
        if (!canDiscardNow()) return;
        let fid = selected.length === 1 ? selected[0] : readyRef.current;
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
        if (chips < 80 * stake) { onLeave(); return; }
        rsfx('coin', { shakeScreen: false });
        startRound();
    };

    // ── derived view state ──────────────────────────────────────
    const g = G.current;
    if (!g) return null;
    const wr = g.wr;
    const meP = g.players[0];
    const myTurn = myTurnNow();
    const canDraw = myTurn && g.phase === 'draw';
    const canDiscard = myTurn && g.phase === 'discard';
    const groupsCards = myGroupCards(g);
    const L = handLayout(g.myGroups, handSize.w || 400, cw);
    const cmap = cardsById(g);
    const myPts = groupsDeadwood(groupsCards, wr);
    let readyId = null;
    if (canDiscard) {
        for (const id of g.myGroups.flat()) {
            if (id === g.drawnOpenId) continue;
            if (checkDeclaration(myGroupCards(g, id), wr).valid) { readyId = id; break; }
        }
    }
    readyRef.current = readyId;
    const pileVisible = g.open.filter((c) => !g.hidden.has(c.id));
    const pileTop = pileVisible[pileVisible.length - 1];
    const pileUnder = pileVisible[pileVisible.length - 2];
    const curP = g.players[g.turn];
    const meOut = meP.status !== 'active';
    let status;
    if (g.phase === 'deal') status = 'Dealing cards…';
    else if (g.phase === 'over') status = 'Round over';
    else if (meOut) status = meP.status === 'dropped' ? `You dropped (${meP.penalty} pts) — watching` : 'Wrong show (80 pts) — watching';
    else if (g.turn === 0) {
        if (g.phase === 'draw') status = 'Your turn — pick from the deck or open pile';
        else if (readyId) status = 'Your hand is ready! Tap Declare';
        else status = 'Discard a card (or drag it to the pile)';
    } else status = `${curP.name} is thinking…`;
    const clockOn = g.turn === 0 && !meOut && (g.phase === 'draw' || g.phase === 'discard') && !summary && !howto;
    const bountyCard = { id: 'bounty', r: g.bounty.r, s: g.bounty.s };
    const TB = Math.round(Math.max(52, Math.min(86, H * 0.17)));
    const AW = Math.round(Math.max(66, Math.min(104, H * 0.2)));
    const pw = Math.round(Math.max(40, Math.min(70, H * 0.15)));
    const opps = g.players.slice(1).map((p, k) => ({ p, i: k + 1 }));
    const leftOpps = opps.slice(0, Math.ceil(opps.length / 2));
    const rightOpps = opps.slice(Math.ceil(opps.length / 2));

    const seat = ({ p, i, flip }) => {
        const out = p.status !== 'active';
        const active = g.turn === i && !out && g.phase !== 'deal' && g.phase !== 'over';
        const count = g.phase === 'deal' ? p.shown : p.hand.filter((c) => !g.hidden.has(c.id)).length;
        const A = TB - 14;
        return (
            <div className={`flex items-center ${flip ? 'flex-row-reverse' : ''}`}>
                <div ref={(el) => { oppRefs.current[i] = el; }} className={`relative z-10 grid place-items-center rounded-full ${active ? 'rummy-breathe' : ''}`} style={{ width: A + 8, height: A + 8 }}>
                    {active && <TimerRing key={g.turnId} secs={TURN_SECS} size={A + 8} />}
                    <Avatar p={p} size={A} dim={out} level={p.level} />
                </div>
                <div className={`flex items-center gap-2 h-[36px] bg-black/40 border border-white/10 ${flip ? 'pr-5 pl-2 -mr-4 rounded-l-xl flex-row-reverse' : 'pl-5 pr-2 -ml-4 rounded-r-xl'}`}>
                    <div className={`leading-tight ${flip ? 'text-right' : ''}`}>
                        <div className="text-[12px] font-bold max-w-[84px] truncate">{p.name}</div>
                        <div className={`text-[10px] font-semibold ${out ? 'text-rose-300' : 'text-emerald-200/80'}`}>
                            {p.status === 'dropped' ? `Dropped · ${p.penalty}` : p.status === 'wrong' ? 'Wrong show' : active && g.busy ? 'Thinking…' : `Lvl ${p.level}`}
                        </div>
                    </div>
                    <div className="relative shrink-0" style={{ opacity: out ? 0.45 : 1 }}>
                        <CardBack w={22} />
                        <span className="absolute inset-0 grid place-items-center text-[12px] font-black text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.9)]">{count}</span>
                    </div>
                </div>
            </div>
        );
    };
    const tool = (Icon, label, onClick, disabled) => (
        <button onClick={onClick} disabled={disabled} aria-label={label}
            className={`w-[36px] h-[36px] rounded-xl grid place-items-center border ${disabled ? 'opacity-40 bg-white/5 border-white/10' : 'bg-white/10 border-white/20 active:scale-95'}`}>
            {React.createElement(Icon, { size: 16 })}
        </button>
    );
    const act = (label, tone, onClick, disabled, pulse) => (
        <button onClick={onClick} disabled={disabled}
            className={`flex-1 h-[40px] rounded-xl font-extrabold text-[13px] bg-gradient-to-b ${tone === 'rose' ? 'from-rose-400 to-rose-600 text-white' : tone === 'amber' ? 'from-amber-300 to-amber-500 text-amber-950' : 'from-emerald-300 to-emerald-500 text-emerald-950'} shadow-[0_3px_0_rgba(0,0,0,0.3),inset_0_1px_0_rgba(255,255,255,0.5)] ${disabled ? 'opacity-40' : 'active:translate-y-[2px]'} ${pulse && !disabled ? 'rummy-pulse' : ''}`}>
            {label}
        </button>
    );
    const labelOf = (gr, w) => { const k = groupKind(gr, w); return <span className={`mt-0.5 px-1 rounded text-[7px] font-black ${LABEL[k].cls}`}>{LABEL[k].short}</span>; };

    return (
        <div className="relative w-full h-full flex flex-col">
            <div className="pointer-events-none absolute inset-0" style={{ boxShadow: 'inset 0 0 0 6px #5a3318, inset 0 0 0 8px #2a1508, inset 0 0 70px rgba(0,0,0,0.55)' }} />
            <div className="pointer-events-none absolute inset-0 opacity-[0.06]" style={{ backgroundImage: 'repeating-linear-gradient(45deg,#fff 0 1px,transparent 1px 4px)' }} />

            {/* top bar */}
            <div className="relative z-10 flex items-center gap-2 px-3 pt-2" style={{ height: TB }}>
                <button onClick={onBack} className="p-2.5 rounded-xl bg-black/30 border border-white/15 shrink-0" aria-label="Back"><ArrowLeft size={20} /></button>
                <div className="flex items-center gap-3">{leftOpps.map(({ p, i }) => <React.Fragment key={i}>{seat({ p, i })}</React.Fragment>)}</div>
                <div className="flex-1 flex flex-col items-center gap-0.5 min-w-0">
                    <div className="flex items-center gap-1.5">
                        <button onClick={openHowto} aria-label="How to play" className="w-[30px] h-[26px] rounded-full grid place-items-center bg-[#3a2212]/85 border border-[#f3d9a4]/35 text-[#f3d9a4]"><HelpCircle size={15} /></button>
                        <BountyPill card={bountyCard} bonus={BONUS} wr={wr} />
                    </div>
                    <div className="text-[11px] font-semibold text-emerald-50/85 truncate max-w-full">{status}</div>
                    {!meOut && g.phase !== 'deal' && <div className="mt-1"><CoachBar groups={groupsCards} progress={declareProgress(groupsCards, wr)} /></div>}
                </div>
                <div className="flex items-center gap-3">{rightOpps.map(({ p, i }) => <React.Fragment key={i}>{seat({ p, i, flip: true })}</React.Fragment>)}</div>
                {rightOpps.length === 0 && <ChipBadge chips={chips} small />}
            </div>

            {/* centre */}
            <div className="relative z-10 flex-1 min-h-0 flex items-center justify-center gap-8 px-3">
                <div className="absolute left-5 top-1/2 -translate-y-1/2 text-left pointer-events-none">
                    <div className="font-display font-black tracking-[0.3em] text-[12px] text-[#f3d9a4]/30">13-CARD · {tier.name.toUpperCase()}</div>
                    <div className="text-[10px] text-emerald-100/45 font-semibold mt-0.5">{stake} chip{stake > 1 ? 's' : ''}/pt · practice, no real money</div>
                </div>
                <div className="flex flex-col items-center">
                    <div className="relative" style={{ width: pw * 1.55, height: pw * 1.4 }}>
                        {g.cut && (
                            <div className="absolute drop-shadow-[0_2px_3px_rgba(0,0,0,0.5)]" style={{ left: 0, top: pw * 0.3, transform: 'rotate(-90deg)' }}>
                                <PlayingCard card={g.cut} wr={wr} w={Math.round(pw * 0.72)} />
                            </div>
                        )}
                        <button ref={deckRef} data-fx="off" onClick={() => userDraw('closed')} aria-label="Draw from closed deck"
                            className={`absolute right-0 top-0 rounded-[6px] ${canDraw ? 'rummy-pulse' : ''}`} style={{ width: pw, height: pw * 1.4 }}>
                            {[3, 2, 1, 0].map((o) => (
                                <div key={o} className="absolute" style={{ left: -o * 1.2, top: -o * 1.2, filter: o === 3 ? 'drop-shadow(0 4px 5px rgba(0,0,0,0.55))' : undefined }}>
                                    <CardBack w={pw} />
                                </div>
                            ))}
                            <span className="absolute -bottom-2 -right-2 min-w-[22px] h-[18px] px-1 rounded-full bg-black/75 border border-white/20 text-[10px] font-black grid place-items-center">{g.deck.length}</span>
                        </button>
                    </div>
                    <span className="mt-2 px-2 py-0.5 rounded-full bg-black/40 text-[9px] font-black tracking-wider text-[#f3d9a4]">WILD {g.cut?.joker ? 'A' : rankLabel(wr)}</span>
                </div>
                <div className="flex flex-col items-center">
                    <button ref={pileRef} data-fx="off" onClick={() => userDraw('open')} aria-label="Draw from open pile"
                        className={`relative rounded-[6px] ${canDraw && pileTop && !isJoker(pileTop, wr) ? 'rummy-pulse' : ''}`} style={{ width: pw, height: pw * 1.4 }}>
                        <div className="absolute inset-0 rounded-[7px] border-2 border-dashed border-white/25" />
                        {pileUnder && <div className="absolute" style={{ transform: 'rotate(-7deg)', left: -2, top: 1 }}><PlayingCard card={pileUnder} wr={wr} w={pw} /></div>}
                        {pileTop && (
                            <motion.div key={pileTop.id} initial={{ scale: 1.08 }} animate={{ scale: 1 }} className="absolute inset-0 drop-shadow-[0_4px_5px_rgba(0,0,0,0.5)]" style={{ transform: 'rotate(3deg)' }}>
                                <PlayingCard card={pileTop} wr={wr} w={pw} />
                            </motion.div>
                        )}
                    </button>
                    <span className="mt-2 px-2 py-0.5 rounded-full bg-black/40 text-[9px] font-black tracking-wider text-emerald-100/80">OPEN PILE</span>
                </div>
                {meOut && g.phase !== 'over' && (
                    <button onClick={simulateRest} className="absolute right-4 top-1/2 -translate-y-1/2 flex items-center gap-1 px-3 py-1.5 rounded-full bg-black/55 border border-white/20 text-[11px] font-bold">
                        <FastForward size={13} /> Skip to result
                    </button>
                )}
                {rightOpps.length > 0 && <div className="absolute right-4 bottom-1"><ChipBadge chips={chips} small /></div>}
                <AnimatePresence>
                    {banner && (
                        <motion.div key={banner.id} initial={{ opacity: 0, scaleX: 0.6 }} animate={{ opacity: 1, scaleX: 1 }} exit={{ opacity: 0 }}
                            className="absolute inset-x-0 top-1/2 -translate-y-1/2 pointer-events-none z-20 flex justify-center">
                            <div className={`px-10 py-2.5 font-display font-black text-xl w-full text-center border-y-2 ${banner.tone === 'red' ? 'bg-gradient-to-r from-rose-600/0 via-rose-600/95 to-rose-600/0 border-rose-200/40' : banner.tone === 'plain' ? 'bg-gradient-to-r from-black/0 via-black/75 to-black/0 border-white/15' : 'bg-gradient-to-r from-amber-500/0 via-amber-400/95 to-amber-500/0 text-amber-950 border-amber-100/50'}`}>
                                {banner.text}
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>

            {/* bottom: me + hand + actions */}
            <div className="relative z-10 flex items-end gap-2 px-3 pb-2" style={{ height: L.ch + LIFT + 26 }}>
                <div className="shrink-0 flex flex-col items-center pb-1" style={{ width: AW }}>
                    <div ref={meRef} className={`relative grid place-items-center rounded-full ${clockOn ? 'rummy-breathe' : ''}`} style={{ width: AW * 0.66 + 10, height: AW * 0.66 + 10 }}>
                        <TurnClock active={clockOn} startMs={g.turnStart} secs={TURN_SECS} size={AW * 0.66 + 10} onTick={tickSound} />
                        <Avatar p={meP} size={AW * 0.66} dim={meOut} level={me.level} />
                    </div>
                    <div className="mt-1 w-full rounded-xl bg-[#3a2212]/85 border border-[#f3d9a4]/25 text-center leading-tight py-0.5">
                        <div className="text-[11px] font-bold truncate px-1">{meP.name}</div>
                        <div className={`text-[15px] font-black ${meOut ? 'text-rose-300' : myPts === 0 ? 'text-emerald-300' : myPts > 50 ? 'text-amber-300' : 'text-white'}`}>{meOut ? meP.penalty : myPts}</div>
                    </div>
                </div>
                <div className="relative flex-1 min-w-0 self-stretch">
                    <AnimatePresence>
                        {toast && (
                            <motion.div key={toast.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                                className="absolute left-1/2 -top-8 -translate-x-1/2 z-[80] px-3 py-1.5 rounded-full bg-black/80 border border-white/15 text-[12px] font-semibold whitespace-nowrap">
                                {toast.text}
                            </motion.div>
                        )}
                    </AnimatePresence>
                    <HandFan
                        handRef={setHandEl} groups={g.myGroups} cmap={cmap} wr={wr} L={L} width="100%" height={L.ch + LIFT + 22}
                        lift={LIFT} selected={selected} hidden={g.hidden} glowId={g.lastDrawnId} drag={drag} onCardDown={onCardDown} isBounty={isBounty}
                        frameOf={(gr) => meldFrame(groupKind(gr.map((id) => cmap[id]).filter(Boolean), wr))}
                        footer={(gr, gi, sp) => {
                            if (g.phase === 'deal' || gr.length < 2) return null;
                            const k = groupKind(gr.map((id) => cmap[id]).filter(Boolean), wr);
                            const wdt = sp.x1 - sp.x0;
                            return (
                                <div className="absolute flex justify-center pointer-events-none" style={{ left: sp.x0, width: wdt, top: L.ch + LIFT + 4 }}>
                                    <span className={`px-1.5 py-[1px] rounded-full text-[10px] font-black whitespace-nowrap shadow ${LABEL[k].cls}`}>{wdt >= 96 ? LABEL[k].long : LABEL[k].short}</span>
                                </div>
                            );
                        }}
                    />
                </div>
                {/* actions float above the hand on the right, so the hand gets the full table width */}
                <div className="absolute right-3 bottom-full mb-1 z-20 flex flex-col gap-2 w-[160px]">
                    <div className="flex justify-between">
                        {tool(smartNext ? Wand2 : ArrowDownUp, smartNext ? 'Auto-group' : 'Sort by suit', sortHand, g.phase === 'deal')}
                        {tool(Layers, 'Group', groupSelected, selected.length < 2)}
                        {tool(ChevronLeft, 'Move left', () => moveSel(-1), selected.length !== 1)}
                        {tool(ChevronRight, 'Move right', () => moveSel(1), selected.length !== 1)}
                    </div>
                    <div className="flex gap-2">
                        {g.turn === 0 && g.phase === 'draw' && !meOut && act('Drop', 'rose', () => setModal({ type: 'drop' }), !canDraw)}
                        {g.turn === 0 && g.phase === 'discard' && !meOut && (
                            <>
                                {act('Discard', 'amber', () => userDiscard(selected[0]), !canDiscard || selected.length !== 1)}
                                {act('Declare', 'emerald', openDeclare, !canDiscard, !!readyId)}
                            </>
                        )}
                        {(g.turn !== 0 || meOut || (g.phase !== 'draw' && g.phase !== 'discard')) && <div className="h-[40px]" />}
                    </div>
                </div>
            </div>

            <FlightLayer flights={flights} wr={wr} />
            <FxLayer fx={fx} />

            {/* modals */}
            <AnimatePresence>
                {modal && (
                    <motion.div key={modal.type} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                        className="absolute inset-0 z-50 grid place-items-center bg-black/60 p-4">
                        {modal.type === 'rules' ? <IndianRules onClose={() => setModal(null)} /> : (
                            <motion.div initial={{ scale: 0.92 }} animate={{ scale: 1 }}
                                className="w-full max-w-md max-h-full overflow-y-auto no-scrollbar rounded-3xl p-4 bg-gradient-to-b from-[#16452f] to-[#0a2618] border border-[#f3d9a4]/25 shadow-2xl">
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
                                            <div className="mt-2 rounded-2xl bg-black/25 p-2"><MiniGroups groups={gs} wr={wr} w={26} label={(gr) => labelOf(gr, wr)} /></div>
                                            <div className={`mt-2 text-[13px] font-bold ${chk.valid ? 'text-emerald-300' : 'text-rose-300'}`}>
                                                {chk.valid ? 'Your groups look valid ✓' : `${chk.reason} Declaring now costs 80 points.`}
                                            </div>
                                            <div className="mt-3 flex gap-2">
                                                <button onClick={() => setModal(null)} className="flex-1 py-2.5 rounded-2xl bg-white/10 border border-white/15 font-bold">Cancel</button>
                                                <button onClick={() => { setModal(null); finishDeclare(roundRef.current, 0, modal.finishId, gs); }}
                                                    className="flex-1 py-2.5 rounded-2xl font-extrabold text-emerald-950 bg-gradient-to-b from-emerald-300 to-emerald-500 shadow-lg">Declare</button>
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
                                            <button onClick={() => setModal(null)} className="flex-1 py-2.5 rounded-2xl bg-white/10 border border-white/15 font-bold">Keep playing</button>
                                            <button onClick={userDrop} className="flex-1 py-2.5 rounded-2xl font-extrabold bg-gradient-to-b from-rose-400 to-rose-600 shadow-lg">Drop</button>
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
                                            <button onClick={() => setModal(null)} className="flex-1 py-2.5 rounded-2xl bg-white/10 border border-white/15 font-bold">Stay</button>
                                            <button onClick={() => { setModal(null); leaveTable(true); }} className="flex-1 py-2.5 rounded-2xl font-extrabold bg-gradient-to-b from-rose-400 to-rose-600 shadow-lg">Leave</button>
                                        </div>
                                    </>
                                )}
                            </motion.div>
                        )}
                    </motion.div>
                )}
            </AnimatePresence>

            <HowToCard open={howto} title="13-Card Rummy"
                lines={[
                    ['Pick & discard', 'each turn take a card from the deck or the open pile, then throw one away.'],
                    ['Arrange 13 cards', 'into sets and sequences — at least two sequences, one of them pure (no joker). The wild rank and printed jokers fill gaps.'],
                    ['Declare', 'when every card is grouped, tap Declare. ⭐ Keep the Bounty card inside a meld when the round ends for bonus chips!'],
                ]}
                onPlay={closeHowto} />
            {howto && (
                <button onClick={() => { closeHowto(); setModal({ type: 'rules' }); }} className="absolute z-[76] bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/60 border border-white/15 text-[11px] font-bold text-[#f3d9a4]">
                    <BookOpen size={13} /> Full rules
                </button>
            )}

            <RoundEndCard open={!!summary} won={summary?.wi === 0}
                winner={summary ? summary.rows[summary.wi] : null}
                title={summary ? (summary.wi === 0 ? 'You won! 🎉' : `${summary.rows[summary.wi].name} wins`) : ''}
                subtitle={summary ? `${summary.how === 'declare' ? 'Valid declaration' : summary.how === 'last' ? 'Everyone else is out' : 'Deck limit — lowest points wins'} · Wild ${summary.cut?.joker ? 'A' : rankLabel(summary.wr)}` : ''}
                delta={summary?.delta || 0} xp={summary?.xp || 0} trophies={summary?.trophies || 0}
                levelUp={summary?.levelsGained || 0} level={me.level}
                extras={summary?.bountyWon ? [`Bounty +${summary.bountyWon}`] : []}
                onHome={() => leaveTable(true)} onLobby={() => leaveTable(false)} onNext={nextRound} nextOk={chips >= 80 * stake}
                nextLabel={chips < 80 * stake ? 'Need chips — lobby' : 'Next round'}>
                {summary && summary.rows.map((r, i) => (
                    <div key={i} className={`flex items-center gap-2.5 px-2.5 py-1.5 border-b border-white/5 last:border-0 ${i === summary.wi ? 'bg-amber-300/10' : ''}`}>
                        <Avatar p={r} size={28} />
                        <div className="w-[78px] shrink-0 min-w-0">
                            <div className="text-[12px] font-bold truncate">{r.name}{r.bounty ? ' ⭐' : ''}</div>
                            <div className={`text-[10px] font-semibold ${r.status === 'winner' ? 'text-amber-300' : r.status === 'lost' ? 'text-emerald-100/60' : 'text-rose-300'}`}>
                                {r.status === 'winner' ? 'Winner' : r.status === 'dropped' ? (r.pts === 20 ? 'First drop' : 'Middle drop') : r.status === 'wrong' ? 'Wrong show' : 'Lost'}
                            </div>
                        </div>
                        <div className="flex-1 min-w-0"><MiniGroups groups={r.groups} wr={summary.wr} w={20} label={(gr) => labelOf(gr, summary.wr)} isBounty={isBounty} /></div>
                        <div className="text-right shrink-0 w-[60px]">
                            <div className="text-[13px] font-black">{r.pts} pts</div>
                            <div className={`text-[11px] font-black ${r.chips >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>{r.chips >= 0 ? '+' : ''}{r.chips}</div>
                        </div>
                    </div>
                ))}
            </RoundEndCard>
        </div>
    );
}

export function IndianRules({ onClose }) {
    const rows = [
        ['Aim', 'Arrange all 13 cards into valid groups and declare first.'],
        ['Sequences & sets', 'Sequence: 3+ cards in a row of one suit. Pure sequence: no jokers. Set: 3–4 cards of one rank in different suits.'],
        ['To declare', 'You need at least two sequences, one of them pure. Every other card must be in a valid set or sequence. A wrong declaration costs 80 points.'],
        ['Jokers', 'Printed jokers and every card of the wild rank (gold J badge) can stand in for any card.'],
        ['Your turn', 'Pick from the closed deck or open pile, then discard one card. Tap, Group, Sort, or drag cards to arrange them.'],
        ['⭐ Bounty card', 'Each round one card is the Bounty (shown at the top). If it sits inside one of your counted melds when the round ends — win or lose — you get 30 chips per point-stake as a bonus.'],
        ['Points', 'Losers pay their ungrouped cards: A, K, Q, J = 10, jokers 0, max 80. First drop 20, middle drop 40.'],
    ];
    return (
        <motion.div initial={{ scale: 0.94 }} animate={{ scale: 1 }}
            className="relative w-full max-w-[620px] max-h-full overflow-y-auto no-scrollbar rounded-3xl p-4 bg-gradient-to-b from-[#1d1410] to-[#0f0a08] border border-[#f3d9a4]/25 shadow-2xl">
            <button onClick={onClose} className="absolute right-3 top-3 w-8 h-8 rounded-full grid place-items-center bg-rose-500/90" aria-label="Close"><X size={16} /></button>
            <div className="font-display font-extrabold text-xl text-[#f3d9a4]">13-Card Rummy rules</div>
            <div className="mt-2 grid sm:grid-cols-2 gap-2">
                {rows.map(([t, d]) => (
                    <div key={t} className="rounded-2xl bg-white/5 border border-white/10 p-3">
                        <div className="font-bold text-[13px] text-amber-200">{t}</div>
                        <div className="text-[12px] text-white/80 mt-0.5 leading-snug">{d}</div>
                    </div>
                ))}
            </div>
            <div className="mt-2 text-center text-[10px] text-white/45">Practice game — no real money</div>
        </motion.div>
    );
}
