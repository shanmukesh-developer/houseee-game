import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronUp, RotateCcw, Layers, ArrowDownUp, BookOpen, X, HelpCircle } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { playSound } from '../../utils/audio';
import { reportGame } from '../../utils/rewards';
import { shuffle } from './engine';
import {
    buildMeldDeck, handValue, analyzeMeld, makeMeld, meldWith, swapTarget, meldAfterSwap,
    smartGroups, pickDiscard, botWantsOpen, planBotTurn,
} from './meldEngine';
import { PlayingCard, CardBack } from './Cards';
import { adaptiveSkill } from '../../utils/difficulty';
import {
    LandscapeStage, FlightLayer, FxLayer, TimerRing, TurnClock, Avatar, HandFan, MiniGroups, ChipBadge, BountyPill, HowToCard, RoundEndCard,
} from './common';
import {
    useStage, useGeom, inRect, useFlights, useFx, handLayout, reorderDrop, useCardDrag, sleep, nextFrame, clamp,
    useElSize, readSeen, markSeen, usePauseOnHide,
} from './stage';

const WR = -1; // no wild rank in meld rummy (printed jokers only)
const TURN_SECS = 50;
const MAX_TURNS = 500;
const SEEN_KEY = 'sv_seen_rummy';
const BOT_POOL = [
    { name: 'Arjun', avatar: '🦁', color: '#f59e0b' },
    { name: 'Meera', avatar: '🦚', color: '#22d3ee' },
    { name: 'Kabir', avatar: '🐯', color: '#f472b6' },
    { name: 'Isha', avatar: '🦋', color: '#a78bfa' },
    { name: 'Rohan', avatar: '🐺', color: '#60a5fa' },
    { name: 'Zara', avatar: '🦊', color: '#fb923c' },
];
const SUITS4 = ['S', 'H', 'C', 'D'];
const quiet = { haptic: false, shakeScreen: false };
const tickSound = () => playSound('tick', quiet);

// biggest table-card width that lets all melds fit the meld area
function meldCardWidth(melds, aw, ah) {
    const maxW = Math.floor(Math.min(58, (ah - 22) / 1.4));
    for (let w = maxW; w >= 22; w -= 2) {
        const th = w * 1.4, step = w * 0.36;
        let x = 0, rows = 1;
        for (const m of melds) {
            const mw = w + step * (m.cards.length - 1);
            if (x > 0 && x + mw > aw - 14) { rows++; x = 0; }
            x += mw + 12;
        }
        if (rows * (th + 14) + 10 <= ah) return w;
    }
    return 22;
}

export default function MeldTable(props) {
    return (
        <LandscapeStage>
            <MeldTableInner {...props} />
        </LandscapeStage>
    );
}

function MeldTableInner({ config, chips, setChips, me, onRoundEnd, onLeave, onExit, trackMission }) {
    const n = config.players;
    const tier = config.tier;
    const BONUS = Math.round(tier.entry / 2);
    const { W, H } = useStage();
    const geom = useGeom();
    const G = useRef(null);
    const [, setTick] = useState(0);
    const rerender = useCallback(() => setTick((t) => t + 1), []);
    const { flights, fly, clearFlights } = useFlights();
    const { fx, burst, pop, clearFx } = useFx();
    const [selected, setSelected] = useState([]);
    const [modal, setModal] = useState(null);
    const [summary, setSummary] = useState(null);
    const [toast, setToast] = useState(null);
    const [banner, setBanner] = useState(null);
    const [howto, setHowto] = useState(() => !readSeen(SEEN_KEY));
    const [handEl, setHandEl] = useState(null);
    const [meldEl, setMeldEl] = useState(null);
    const handSize = useElSize(handEl);
    const meldSize = useElSize(meldEl);
    const deckRef = useRef(null);
    const pileRef = useRef(null);
    const oppRefs = useRef([]);
    const meRef = useRef(null);
    const ptsRef = useRef(null);
    const chipRef = useRef(null);
    const handElRef = useRef(null);
    const roundRef = useRef(0);
    const alive = useRef(true);
    const toastT = useRef(null);
    const dealerRef = useRef(Math.floor(Math.random() * n));
    const [seats] = useState(() => {
        const bots = shuffle(BOT_POOL).slice(0, n - 1).map((b) => ({ ...b, isBot: true, skill: 0.6 + adaptiveSkill('/rummy') * 0.28 + Math.random() * 0.1, level: 1 + Math.floor(Math.random() * 18) }));
        return [{ name: me.name, avatar: me.avatar, color: '#facc15', isBot: false, level: me.level }, ...bots];
    });
    useEffect(() => { handElRef.current = handEl; }, [handEl]);

    // sizes
    const TB = Math.round(clamp(H * 0.17, 52, 86));
    const cw = Math.round(clamp(H * 0.19, 48, 92));
    const ch = Math.round(cw * 1.4);
    const LIFT = 14;
    const pw = Math.round(clamp(H * 0.15, 40, 78));
    const AW = Math.round(clamp(H * 0.2, 66, 104));

    const stale = (rid) => !alive.current || rid !== roundRef.current;
    const showToast = useCallback((text) => {
        clearTimeout(toastT.current);
        setToast({ text, id: Date.now() });
        toastT.current = setTimeout(() => setToast(null), 2300);
    }, []);
    const showBanner = useCallback((text, tone = 'green', ms = 1500) => {
        const id = Date.now() + Math.random();
        setBanner({ text, tone, id });
        setTimeout(() => setBanner((b) => (b && b.id === id ? null : b)), ms);
    }, []);

    const cardsById = (g) => {
        const m = {};
        g.players[0].hand.forEach((c) => { m[c.id] = c; });
        return m;
    };
    const groupCards = (g) => {
        const m = cardsById(g);
        return g.myGroups.map((gr) => gr.map((id) => m[id]).filter(Boolean));
    };
    const meldNode = (id) => document.querySelector(`[data-meld="${id}"]`);
    const cardNode = (id) => document.querySelector(`[data-rcard="${id}"]`);
    const isBounty = (c) => { const b = G.current && G.current.bounty; return !!(b && c && !c.joker && c.r === b.r && c.s === b.s); };

    // ── bounty (twist): the first player to put the bounty card on the table claims it ──
    const checkBounty = (g, pi, cards, at) => {
        const b = g.bounty;
        if (!b || b.by != null || !cards.some(isBounty)) return;
        b.by = pi;
        if (pi === 0) {
            showBanner(`Bounty claimed! +${BONUS}`, 'gold', 1500);
            burst(at, { n: 22, spread: 90 });
            playSound('coin', quiet);
        } else {
            showBanner(`${g.players[pi].name} grabbed the bounty`, 'plain', 1300);
        }
    };
    const payBounty = (g) => {
        const b = g.bounty;
        if (!b || b.by !== 0 || b.paid) return;
        b.paid = true;
        setChips((c) => c + BONUS);
        pop(geom.center(chipRef.current), `+${BONUS}`, '#fde047');
    };

    // ── state ops ───────────────────────────────────────────────
    const applyDraw = (g, pi, src) => {
        if (src === 'closed' && !g.deck.length) {
            const top = g.open.pop();
            g.deck = shuffle(g.open);
            g.open = top ? [top] : [];
            if (g.deck.length) showToast('Closed deck reshuffled from the discard pile');
        }
        const card = src === 'open' ? g.open.pop() : g.deck.pop();
        if (!card) return null;
        g.players[pi].hand.push(card);
        g.drawnOpenId = src === 'open' ? card.id : null;
        if (pi === 0) { g.myGroups = [...g.myGroups, [card.id]]; g.lastDrawnId = card.id; }
        g.phase = 'play';
        return card;
    };
    const removeFromHand = (g, pi, ids) => {
        const p = g.players[pi];
        p.hand = p.hand.filter((c) => !ids.includes(c.id));
        if (pi === 0) g.myGroups = g.myGroups.map((gr) => gr.filter((x) => !ids.includes(x))).filter((gr) => gr.length);
    };
    const takeSnapshot = (g) => {
        const p = g.players[0];
        g.snapshot = { hand: p.hand.slice(), groups: g.myGroups.map((gr) => gr.slice()), melds: g.melds.map((m) => ({ ...m, cards: m.cards.slice() })), hasLaid: p.hasLaid, lays: g.myLays, bountyBy: g.bounty.by };
        g.turnActions = 0;
        g.mustUse = new Set();
    };

    // ── round end ───────────────────────────────────────────────
    const endRound = (rid, wi, how) => {
        const g = G.current;
        if (!g || g.phase === 'over') return;
        g.phase = 'over';
        g.busy = true;
        g.hidden.clear();
        g.hiddenMelds.clear();
        if (wi == null) {
            let best = Infinity;
            g.players.forEach((p, i) => { const v = handValue(p.hand); if (v < best) { best = v; wi = i; } });
        }
        payBounty(g);
        const pot = tier.entry * n;
        const rows = g.players.map((p, i) => ({
            name: p.name, avatar: p.avatar, color: p.color, level: p.level, isMe: i === 0,
            winner: i === wi, pts: i === wi ? 0 : handValue(p.hand), cards: p.hand.slice(),
            chips: i === wi ? pot - tier.entry : -tier.entry, bounty: g.bounty.by === i,
        }));
        const won = wi === 0;
        let levelsGained = 0;
        const xp = (won ? 60 : 20) + g.myLays * 5;
        if (!g.settled) {
            g.settled = true;
            if (won) setChips((c) => c + pot);
            const res = onRoundEnd({ won, xp, trophies: won ? tier.trophies : 0 }) || {};
            levelsGained = res.levelsGained || 0;
            reportGame(won ? 'win' : 'lose', { bonus: Math.min(40, g.myLays * 4 + (g.bounty.by === 0 ? 10 : 0)) });
        }
        setSelected([]);
        setModal(null);
        const bountyWon = g.bounty.by === 0 ? BONUS : 0;
        setSummary({ rows, wi, how, pot, xp, levelsGained, trophies: won ? tier.trophies : 0, bountyWon, delta: (won ? pot - tier.entry : -tier.entry) + bountyWon });
        playSound(won ? 'win' : 'lose');
        rerender();
    };

    const beginTurn = (rid) => {
        const g = G.current;
        g.turnId++;
        g.phase = 'draw';
        g.drawnOpenId = null;
        g.turnStart = Date.now();
        g.busy = false;
        g.mustUse = new Set();
        rerender();
        if (g.players[g.turn].isBot) botTurn(rid);
        else playSound('turn', { shakeScreen: false });
    };
    const advance = (rid) => {
        const g = G.current;
        if (stale(rid) || g.phase === 'over') return;
        g.turn = (g.turn + 1) % n;
        g.totalTurns++;
        if (g.totalTurns > MAX_TURNS) { endRound(rid, null, 'limit'); return; }
        beginTurn(rid);
    };

    // ── bots ────────────────────────────────────────────────────
    const botTurn = async (rid) => {
        const g = G.current;
        const pi = g.turn;
        const p = g.players[pi];
        g.busy = true;
        rerender();
        await sleep(900 + Math.random() * 800);
        if (stale(rid)) return;
        const top = g.open[g.open.length - 1];
        const src = botWantsOpen(p.hand, top, p.hasLaid, g.melds, p.skill) ? 'open' : 'closed';
        const from = geom.center(src === 'open' ? pileRef.current : deckRef.current);
        const card = applyDraw(g, pi, src);
        if (!card) { endRound(rid, null, 'limit'); return; }
        g.hidden.add(card.id);
        rerender();
        playSound('pop', quiet);
        await fly(from, geom.center(oppRefs.current[pi]), card, src === 'open', 0.4, Math.round(pw * 0.8));
        if (stale(rid)) return;
        g.hidden.delete(card.id);
        rerender();
        const plan = planBotTurn(p.hand, p.hasLaid, g.melds, pi, g.drawnOpenId);
        const av = () => geom.center(oppRefs.current[pi]);
        for (const a of plan.actions) {
            await sleep(480 + Math.random() * 260);
            if (stale(rid)) return;
            if (a.type === 'lay') {
                const cards = a.ids.map((id) => p.hand.find((c) => c.id === id));
                if (cards.some((c) => !c) || p.hand.length - cards.length < 1) continue;
                const m = makeMeld(cards, pi, a.meldId);
                if (!m) continue;
                removeFromHand(g, pi, a.ids);
                g.melds.push(m);
                g.hiddenMelds.add(m.id);
                p.hasLaid = true;
                rerender();
                await nextFrame();
                const to = geom.center(meldNode(m.id));
                await Promise.all(cards.map((c, i) => sleep(i * 55).then(() => fly(av(), to, c, true, 0.36, 40))));
                if (stale(rid)) return;
                g.hiddenMelds.delete(m.id);
                playSound('mark', quiet);
                burst(to, { n: 8, spread: 40, colors: ['#ffffff', '#d1fae5', '#a7f3d0'] });
                checkBounty(g, pi, cards, to);
                rerender();
            } else if (a.type === 'add') {
                const mi = g.melds.findIndex((m) => m.id === a.meldId);
                const cards = a.ids.map((id) => p.hand.find((c) => c.id === id));
                if (mi < 0 || cards.some((c) => !c) || p.hand.length - cards.length < 1) continue;
                const nm = meldWith(g.melds[mi], cards);
                if (!nm) continue;
                const to = geom.center(meldNode(a.meldId));
                await fly(av(), to, cards[0], true, 0.36, 40);
                if (stale(rid)) return;
                removeFromHand(g, pi, a.ids);
                g.melds[mi] = nm;
                playSound('place', quiet);
                checkBounty(g, pi, cards, to);
                rerender();
            } else if (a.type === 'swap') {
                const mi = g.melds.findIndex((m) => m.id === a.meldId);
                const c = p.hand.find((x) => x.id === a.cardId);
                if (mi < 0 || !c) continue;
                const j = swapTarget(g.melds[mi], c);
                if (!j) continue;
                const nm = meldAfterSwap(g.melds[mi], j, c);
                if (!nm) continue;
                await fly(av(), geom.center(meldNode(a.meldId)), c, true, 0.34, 40);
                if (stale(rid)) return;
                removeFromHand(g, pi, [c.id]);
                g.melds[mi] = nm;
                p.hand.push(j);
                rerender();
                showBanner(`${p.name} swapped a joker!`, 'gold', 1100);
                playSound('move', quiet);
                checkBounty(g, pi, [c], geom.center(meldNode(a.meldId)));
                await fly(geom.center(meldNode(a.meldId)), av(), j, true, 0.34, 40);
                if (stale(rid)) return;
            }
        }
        await sleep(500 + Math.random() * 350);
        if (stale(rid)) return;
        const dc = p.hand.find((c) => c.id === plan.discardId) || pickDiscard(p.hand, g.drawnOpenId, g.melds);
        const from2 = geom.center(oppRefs.current[pi]);
        p.hand = p.hand.filter((c) => c.id !== dc.id);
        g.open.push(dc);
        g.hidden.add(dc.id);
        g.phase = 'passing';
        rerender();
        playSound('place', quiet);
        await fly(from2, geom.center(pileRef.current), dc, true, 0.38, pw);
        if (stale(rid)) return;
        g.hidden.delete(dc.id);
        rerender();
        if (!p.hand.length) {
            showBanner(`${p.name} played out!`, 'gold', 1400);
            await sleep(1100);
            if (stale(rid)) return;
            endRound(rid, pi, 'out');
            return;
        }
        advance(rid);
    };

    // ── deal ────────────────────────────────────────────────────
    const startRound = async () => {
        const rid = ++roundRef.current;
        setSummary(null);
        setSelected([]);
        setModal(null);
        clearFlights();
        clearFx();
        const deck = buildMeldDeck();
        dealerRef.current = (dealerRef.current + 1) % n;
        const players = seats.map((s) => ({ ...s, hand: [], shown: 0, hasLaid: false }));
        const g = {
            players, deck, open: [], melds: [], turn: dealerRef.current, phase: 'deal', busy: true,
            hidden: new Set(), hiddenMelds: new Set(), myGroups: [], turnId: 0, turnStart: 0, clockKey: 0,
            drawnOpenId: null, lastDrawnId: null, totalTurns: 0, settled: false, snapshot: null,
            mustUse: new Set(), turnActions: 0, myLays: 0, paid: false,
            bounty: { r: 1 + Math.floor(Math.random() * 13), s: SUITS4[Math.floor(Math.random() * 4)], by: null, paid: false },
        };
        G.current = g;
        rerender();
        await sleep(450);
        if (stale(rid)) return;
        // entry fee only once the round really starts (never twice on a remount)
        g.paid = true;
        setChips((c) => c - tier.entry);
        playSound('draw', { shakeScreen: false });
        let last = Promise.resolve();
        for (let k = 0; k < 13; k++) {
            for (let j = 1; j <= n; j++) {
                const pi = (g.turn + j) % n;
                const p = g.players[pi];
                p.hand.push(g.deck.pop());
                const to = pi === 0 ? geom.center(handElRef.current) : geom.center(oppRefs.current[pi]);
                last = fly(geom.center(deckRef.current), to, null, false, 0.32, 36).then(() => {
                    if (stale(rid)) return;
                    p.shown++;
                    if (pi === 0) g.myGroups = [p.hand.slice(0, p.shown).map((c) => c.id)];
                    rerender();
                });
                await sleep(n === 2 ? 70 : 46);
                if (stale(rid)) return;
            }
        }
        await last;
        await sleep(250);
        if (stale(rid)) return;
        g.myGroups = smartGroups(g.players[0].hand);
        playSound('mark', quiet);
        rerender();
        const top = g.deck.pop();
        await fly(geom.center(deckRef.current), geom.center(pileRef.current), top, true, 0.38, pw);
        if (stale(rid)) return;
        g.open.push(top);
        g.turn = (g.turn + 1) % n;
        showBanner(g.turn === 0 ? 'You start!' : `${g.players[g.turn].name} starts`, 'green', 1500);
        playSound('turn', { shakeScreen: false });
        await sleep(1100);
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
        return !!g && g.turn === 0 && !g.busy && (g.phase === 'draw' || g.phase === 'play');
    };
    const canPlayNow = () => myTurnNow() && G.current.phase === 'play';

    const userDraw = async (src) => {
        const g = G.current;
        if (!g || g.phase === 'deal' || g.phase === 'over') return;
        if (!myTurnNow()) { if (!g.busy || g.turn !== 0) showToast('Wait for your turn'); return; }
        if (g.phase === 'play') { showToast('You already drew — lay melds or discard'); return; }
        if (src === 'open' && !g.open.length) return;
        const rid = roundRef.current;
        g.busy = true;
        const from = geom.center(src === 'open' ? pileRef.current : deckRef.current);
        const card = applyDraw(g, 0, src);
        if (!card) { endRound(rid, null, 'limit'); return; }
        g.hidden.add(card.id);
        rerender();
        playSound('pop', { shakeScreen: false });
        const L = handLayout(g.myGroups, handSize.w || 400, cw);
        const hr = geom.rect(handElRef.current);
        const it = L.items[card.id];
        const to = hr && it ? { x: hr.left + it.x + cw / 2, y: hr.top + LIFT + ch / 2 } : geom.center(handElRef.current);
        await fly(from, to, card, true, 0.42, cw);
        if (stale(rid)) return;
        g.hidden.delete(card.id);
        takeSnapshot(g);
        g.busy = false;
        rerender();
    };

    const layGroup = async (gi) => {
        const g = G.current;
        if (!canPlayNow()) return;
        const cards = groupCards(g)[gi];
        if (!cards || !analyzeMeld(cards)) { showToast('That group is not a valid set or sequence'); return; }
        if (g.players[0].hand.length - cards.length < 1) { showToast('Keep one card to discard at the end of your turn'); playSound('error', { shakeScreen: false }); return; }
        const rid = roundRef.current;
        const froms = cards.map((c) => geom.center(cardNode(c.id)));
        const m = makeMeld(cards, 0);
        g.busy = true;
        removeFromHand(g, 0, cards.map((c) => c.id));
        g.melds.push(m);
        g.hiddenMelds.add(m.id);
        g.players[0].hasLaid = true;
        g.myLays++;
        g.turnActions++;
        cards.forEach((c) => g.mustUse.delete(c.id));
        setSelected([]);
        rerender();
        await nextFrame();
        const to = geom.center(meldNode(m.id));
        await Promise.all(cards.map((c, i) => sleep(i * 45).then(() => fly(froms[i], to, c, true, 0.34, 40))));
        if (stale(rid)) return;
        g.hiddenMelds.delete(m.id);
        g.busy = false;
        playSound('combo', { shakeScreen: false });
        burst(to, { n: 14, spread: 60 });
        pop(geom.center(ptsRef.current), `−${handValue(cards)}`, '#86efac');
        checkBounty(g, 0, cards, to);
        trackMission('lay');
        rerender();
    };

    const playOnMeld = async (meldId, ids) => {
        const g = G.current;
        if (!canPlayNow()) { if (g && g.turn === 0 && g.phase === 'draw' && !g.busy) showToast('Draw a card first'); return; }
        if (!ids.length) { showToast('Select a card in your hand, then tap a meld'); return; }
        const p = g.players[0];
        if (!p.hasLaid) { showToast('Lay a meld of your own first, then you can add to table melds'); playSound('error', { shakeScreen: false }); return; }
        const mi = g.melds.findIndex((m) => m.id === meldId);
        if (mi < 0) return;
        const cards = ids.map((id) => p.hand.find((c) => c.id === id)).filter(Boolean);
        if (!cards.length) return;
        const rid = roundRef.current;
        const to = geom.center(meldNode(meldId));
        // joker swap
        const j = cards.length === 1 ? swapTarget(g.melds[mi], cards[0]) : null;
        if (j) {
            const nm = meldAfterSwap(g.melds[mi], j, cards[0]);
            if (!nm) return;
            g.busy = true;
            const from = geom.center(cardNode(cards[0].id));
            g.hidden.add(cards[0].id);
            rerender();
            await fly(from, to, cards[0], true, 0.32, 40);
            if (stale(rid)) return;
            g.hidden.delete(cards[0].id);
            p.hand = p.hand.filter((c) => c.id !== cards[0].id);
            p.hand.push(j);
            g.myGroups = g.myGroups.map((gr) => gr.map((x) => (x === cards[0].id ? j.id : x)));
            g.hidden.add(j.id);
            g.melds[mi] = nm;
            g.mustUse.add(j.id);
            g.turnActions++;
            setSelected([]);
            checkBounty(g, 0, cards, to);
            rerender();
            await nextFrame();
            const jt = geom.center(cardNode(j.id));
            await fly(to, jt, j, true, 0.34, cw);
            if (stale(rid)) return;
            g.hidden.delete(j.id);
            g.busy = false;
            playSound('move', { shakeScreen: false });
            burst(jt, { n: 10, spread: 46, colors: ['#c084fc', '#f472b6', '#fde68a'] });
            showToast('Joker is yours — use it in a meld this turn');
            trackMission('swap');
            rerender();
            return;
        }
        const nm = meldWith(g.melds[mi], cards);
        if (!nm) { showToast("Those cards don't fit that meld"); playSound('error', { shakeScreen: false }); return; }
        if (p.hand.length - cards.length < 1) { showToast('Keep one card to discard at the end of your turn'); return; }
        g.busy = true;
        const froms = cards.map((c) => geom.center(cardNode(c.id)));
        removeFromHand(g, 0, cards.map((c) => c.id));
        cards.forEach((c) => g.hidden.add(c.id));
        setSelected([]);
        rerender();
        await Promise.all(cards.map((c, i) => fly(froms[i], to, c, true, 0.32, 40)));
        if (stale(rid)) return;
        g.melds[mi] = nm;
        cards.forEach((c) => { g.hidden.delete(c.id); g.mustUse.delete(c.id); });
        g.turnActions++;
        g.busy = false;
        playSound('place', { shakeScreen: false });
        burst(to, { n: 8, spread: 40 });
        pop(geom.center(ptsRef.current), `−${handValue(cards)}`, '#86efac');
        checkBounty(g, 0, cards, to);
        trackMission('add', cards.length);
        rerender();
    };

    const undo = () => {
        const g = G.current;
        if (!canPlayNow() || !g.snapshot || !g.turnActions) return;
        const s = g.snapshot;
        const p = g.players[0];
        p.hand = s.hand.slice();
        p.hasLaid = s.hasLaid;
        g.myGroups = s.groups.map((gr) => gr.slice());
        g.melds = s.melds.map((m) => ({ ...m, cards: m.cards.slice() }));
        g.myLays = s.lays;
        g.bounty.by = s.bountyBy;
        g.turnActions = 0;
        g.mustUse = new Set();
        setSelected([]);
        playSound('move', { shakeScreen: false });
        showToast('Moves this turn undone');
        rerender();
    };

    const userDiscard = async (id) => {
        const g = G.current;
        if (!canPlayNow() || !id) return;
        const p = g.players[0];
        const card = p.hand.find((c) => c.id === id);
        if (!card) return;
        const pending = p.hand.filter((c) => g.mustUse.has(c.id));
        if (pending.length) { showToast('Use the swapped joker in a meld this turn (or tap Undo)'); playSound('error', { shakeScreen: false }); return; }
        if (id === g.drawnOpenId && p.hand.length > 1) { showToast("You can't discard the card you just picked from the pile"); playSound('error', { shakeScreen: false }); return; }
        const rid = roundRef.current;
        g.busy = true;
        const from = geom.center(cardNode(id));
        removeFromHand(g, 0, [id]);
        g.open.push(card);
        g.hidden.add(id);
        g.lastDrawnId = null;
        g.phase = 'passing';
        setSelected([]);
        rerender();
        playSound('place', { shakeScreen: false });
        payBounty(g);
        await fly(from, geom.center(pileRef.current), card, true, 0.38, pw);
        if (stale(rid)) return;
        g.hidden.delete(id);
        rerender();
        if (!p.hand.length) {
            showBanner('You played out!', 'gold', 1400);
            burst(geom.center(meRef.current), { n: 26, spread: 110 });
            await sleep(1000);
            if (stale(rid)) return;
            endRound(rid, 0, 'out');
            return;
        }
        advance(rid);
    };

    const autoPlay = async () => {
        if (!myTurnNow()) return;
        showToast('Time up — auto play');
        if (G.current.phase === 'draw') await userDraw('closed');
        const g = G.current;
        if (!g || g.turn !== 0 || g.phase !== 'play' || g.busy) return;
        if (g.players[0].hand.some((c) => g.mustUse.has(c.id))) undo();
        const d = pickDiscard(g.players[0].hand, g.drawnOpenId, g.melds);
        if (d) userDiscard(d.id);
    };

    useEffect(() => {
        const g = G.current;
        if (!g || summary || howto || g.turn !== 0 || g.busy || !['draw', 'play'].includes(g.phase)) return undefined;
        const left = Math.max(0, TURN_SECS * 1000 - (Date.now() - g.turnStart));
        const t = setTimeout(autoPlay, left);
        return () => clearTimeout(t);
    });

    // the how-to card and the app being in the background both pause your clock
    const pauseClock = (ms) => {
        const g = G.current;
        if (!g || g.turn !== 0 || !['draw', 'play'].includes(g.phase)) return;
        g.turnStart += ms;
        g.clockKey++;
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

    // ── arranging ───────────────────────────────────────────────
    const toggleSelect = (id) => {
        setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
        playSound('tap', quiet);
    };
    const sortHand = () => {
        const g = G.current;
        if (!g || g.phase === 'deal') return;
        g.myGroups = smartGroups(g.players[0].hand);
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
        const picked = g.myGroups.flat().filter((id) => sel.has(id) && m[id]).map((id) => m[id]);
        const info = analyzeMeld(picked);
        const ordered = (info ? info.ordered : picked.slice().sort((a, b) => a.s.localeCompare(b.s) || a.r - b.r)).map((c) => c.id);
        const rest = g.myGroups.map((gr) => gr.filter((id) => !sel.has(id)));
        rest.splice(Math.max(0, firstGi), 0, ordered);
        g.myGroups = rest.filter((gr) => gr.length);
        setSelected([]);
        playSound('mark', { shakeScreen: false });
        rerender();
    };

    const { drag, onCardDown } = useCardDrag({
        enabled: (id) => { const g = G.current; return !!g && g.phase !== 'deal' && !summary && !g.hidden.has(id); },
        onTap: toggleSelect,
        onDrop: (id, p) => {
            const g = G.current;
            if (inRect(p, geom.rect(pileRef.current), 24)) {
                if (canPlayNow()) { userDiscard(id); return; }
                showToast(g.turn === 0 && g.phase === 'draw' ? 'Draw a card first' : 'Wait for your turn');
            }
            for (const m of g.melds) {
                if (inRect(p, geom.rect(meldNode(m.id)), 6)) {
                    const ids = selected.includes(id) && selected.length > 1 ? selected : [id];
                    playOnMeld(m.id, ids);
                    return;
                }
            }
            const hr = geom.rect(handElRef.current);
            if (!hr) return;
            const L = handLayout(g.myGroups, handSize.w || 400, cw);
            g.myGroups = reorderDrop(g.myGroups, id, p.x - hr.left, L);
            playSound('move', quiet);
            rerender();
        },
    });

    const onBack = () => {
        const g = G.current;
        if (g && g.phase !== 'over' && g.paid && !g.settled) setModal({ type: 'leave' });
        else { roundRef.current++; onExit(); }
    };
    const nextRound = () => {
        if (chips < tier.entry) { onLeave(); return; }
        playSound('coin', { shakeScreen: false });
        startRound();
    };

    // ── view ────────────────────────────────────────────────────
    const g = G.current;
    const clockOn = !!g && g.turn === 0 && (g.phase === 'draw' || g.phase === 'play') && !summary && !howto;
    if (!g) return null;
    const meP = g.players[0];
    const myTurn = myTurnNow();
    const canDraw = myTurn && g.phase === 'draw';
    const canPlay = myTurn && g.phase === 'play';
    const cmap = cardsById(g);
    const gcards = groupCards(g);
    const handW = handSize.w || Math.max(200, W - AW - 120);
    const L = handLayout(g.myGroups, handW, cw);
    const myPts = handValue(meP.hand);
    const pileVisible = g.open.filter((c) => !g.hidden.has(c.id));
    const pileTop = pileVisible[pileVisible.length - 1];
    const pileUnder = pileVisible[pileVisible.length - 2];
    const selCards = selected.map((id) => cmap[id]).filter(Boolean);
    const meldOk = (m) => {
        if (!canPlay || !meP.hasLaid || !selCards.length) return null;
        if (selCards.length === 1 && swapTarget(m, selCards[0])) return 'swap';
        if (meP.hand.length - selCards.length >= 1 && meldWith(m, selCards)) return 'add';
        return null;
    };
    const tw = meldCardWidth(g.melds, meldSize.w || 400, meldSize.h || 160);
    const curP = g.players[g.turn];
    let status;
    if (g.phase === 'deal') status = 'Dealing…';
    else if (g.phase === 'over') status = 'Round over';
    else if (g.turn === 0) {
        if (g.phase === 'draw') status = 'Your turn — draw a card';
        else if (meP.hand.some((c) => g.mustUse.has(c.id))) status = 'Use the swapped joker this turn';
        else status = meP.hand.length === 1 ? 'Discard your last card to win!' : 'Lay melds, add cards, then discard';
    } else status = `${curP.name} is playing…`;
    const opps = g.players.slice(1).map((p, k) => ({ p, i: k + 1 }));
    const leftOpps = opps.slice(0, Math.ceil(opps.length / 2));
    const rightOpps = opps.slice(Math.ceil(opps.length / 2));
    const canUndo = canPlay && g.turnActions > 0;
    const b = g.bounty;
    const bountyCard = { id: 'bounty', r: b.r, s: b.s };

    const seat = ({ p, i, flip }) => {
        const active = g.turn === i && g.phase !== 'deal' && g.phase !== 'over';
        const count = g.phase === 'deal' ? p.shown : p.hand.filter((c) => !g.hidden.has(c.id)).length;
        const A = TB - 16;
        const plate = (
            <div className={`flex items-center gap-2 h-[36px] bg-gradient-to-b from-black/50 to-black/30 border border-white/10 ${flip ? 'pr-5 pl-2 -mr-4 rounded-l-xl flex-row-reverse' : 'pl-5 pr-2 -ml-4 rounded-r-xl'}`}>
                <div className={`leading-tight ${flip ? 'text-right' : ''}`}>
                    <div className="text-[12px] font-bold max-w-[84px] truncate">{p.name}</div>
                    <div className="text-[10px] text-emerald-200/80 font-semibold">{active && g.busy ? 'Playing…' : p.hasLaid ? 'Laid ✓' : `Lvl ${p.level}`}</div>
                </div>
                <div className="relative shrink-0">
                    <CardBack w={22} />
                    <span className="absolute inset-0 grid place-items-center text-[12px] font-black text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.9)]">{count}</span>
                </div>
            </div>
        );
        return (
            <div className={`flex items-center ${flip ? 'flex-row-reverse' : ''}`}>
                <div ref={(el) => { oppRefs.current[i] = el; }} className={`relative z-10 grid place-items-center rounded-full ${active ? 'rummy-breathe' : ''}`} style={{ width: A + 10, height: A + 10 }}>
                    {active && <TimerRing key={g.turnId} secs={TURN_SECS} size={A + 10} />}
                    <Avatar p={p} size={A} level={p.level} />
                </div>
                {plate}
            </div>
        );
    };

    return (
        <div className="relative w-full h-full flex flex-col">
            {/* top bar */}
            <div className="relative z-10 flex items-center gap-2 pl-3.5 pr-3.5 pt-2.5" style={{ height: TB }}>
                <button onClick={onBack} className="p-2.5 rounded-xl bg-black/30 border border-white/15 shrink-0" aria-label="Back"><ArrowLeft size={20} /></button>
                <div className="flex items-center gap-3">{leftOpps.map(({ p, i }) => <React.Fragment key={i}>{seat({ p, i })}</React.Fragment>)}</div>
                <div className="flex-1 flex flex-col items-center gap-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                        <button onClick={openHowto} aria-label="How to play" className="w-[30px] h-[26px] rounded-full grid place-items-center bg-[#3a2212]/85 border border-[#f3d9a4]/35 text-[#f3d9a4]"><HelpCircle size={15} /></button>
                        <BountyPill card={bountyCard} bonus={BONUS} wr={WR} claimed={b.by != null} claimedBy={b.by === 0 ? 'You' : b.by != null ? g.players[b.by].name : ''} />
                    </div>
                    <div className="text-[11px] font-semibold text-emerald-50/90 truncate max-w-full drop-shadow">{status}</div>
                </div>
                <div className="flex items-center gap-3">{rightOpps.map(({ p, i }) => <React.Fragment key={i}>{seat({ p, i, flip: true })}</React.Fragment>)}</div>
                {rightOpps.length === 0 && <div ref={chipRef}><ChipBadge chips={chips} small /></div>}
            </div>

            {/* middle: meld area + piles */}
            <div className="relative z-10 flex-1 min-h-0 flex gap-3 pl-3.5 pr-3.5 pt-2 pb-1">
                <div ref={setMeldEl} className="relative flex-1 min-w-0 rounded-2xl border border-amber-200/35 bg-black/15 shadow-[inset_0_3px_14px_rgba(0,0,0,0.4),0_1px_0_rgba(255,255,255,0.08)]">
                    <div className="absolute inset-0 overflow-y-auto no-scrollbar p-2 flex flex-wrap content-start gap-x-3 gap-y-3.5">
                        {g.melds.map((m) => {
                            const ok = meldOk(m);
                            const step = tw * 0.36;
                            const owner = g.players[m.owner];
                            const hid = g.hiddenMelds.has(m.id);
                            return (
                                <motion.button key={m.id} data-meld={m.id} data-fx="off"
                                    onClick={() => playOnMeld(m.id, selected)}
                                    initial={{ opacity: 0, scale: 0.85 }}
                                    animate={{ opacity: hid ? 0 : 1, scale: hid ? 0.85 : 1 }}
                                    transition={{ type: 'spring', stiffness: 420, damping: 18 }}
                                    className={`relative shrink-0 rounded-[7px] ${ok === 'swap' ? 'rummy-pulse' : ok === 'add' ? 'rummy-glowg' : ''}`}
                                    style={{ width: tw + step * (m.cards.length - 1), height: tw * 1.4 }}>
                                    {m.cards.map((c, k) => (
                                        <motion.div key={c.id} initial={false} animate={{ x: k * step }} transition={{ type: 'spring', stiffness: 500, damping: 34 }}
                                            className="absolute left-0 top-0" style={{ filter: 'drop-shadow(-1px 2px 2px rgba(0,0,0,0.4))' }}>
                                            <PlayingCard card={c} wr={WR} w={tw} bounty={isBounty(c)} />
                                        </motion.div>
                                    ))}
                                    <span className="absolute left-1/2 -bottom-2 -translate-x-1/2 w-6 h-[4px] rounded-full" style={{ background: owner?.color || '#fff' }} />
                                </motion.button>
                            );
                        })}
                        {!g.melds.length && g.phase !== 'deal' && (
                            <div className="m-auto text-center text-[12px] text-emerald-50/50 font-semibold px-6">
                                Melds laid on the table appear here.<br />Valid melds in your hand show a green <ChevronUp size={12} className="inline -mt-0.5" /> button.
                            </div>
                        )}
                    </div>
                    <button onClick={undo} disabled={!canUndo} aria-label="Undo this turn"
                        className={`absolute right-2 bottom-2 w-11 h-11 rounded-full grid place-items-center border-2 shadow-lg transition ${canUndo ? 'bg-gradient-to-b from-rose-400 to-rose-600 border-rose-100/70' : 'bg-black/30 border-white/15 opacity-60'}`}>
                        <RotateCcw size={18} />
                    </button>
                    <AnimatePresence>
                        {banner && (
                            <motion.div key={banner.id} initial={{ opacity: 0, scaleX: 0.6 }} animate={{ opacity: 1, scaleX: 1 }} exit={{ opacity: 0 }}
                                className="absolute inset-x-0 top-1/2 -translate-y-1/2 pointer-events-none z-20 flex justify-center">
                                <div className={`px-10 py-2.5 font-display font-black text-xl tracking-wide shadow-2xl border-y-2 w-full text-center ${banner.tone === 'gold' ? 'bg-gradient-to-r from-amber-500/0 via-amber-400/95 to-amber-500/0 text-amber-950 border-amber-100/50' : banner.tone === 'plain' ? 'bg-gradient-to-r from-black/0 via-black/75 to-black/0 border-white/15' : 'bg-gradient-to-r from-emerald-600/0 via-emerald-500/95 to-emerald-600/0 text-white border-emerald-100/40'}`}>
                                    {banner.text}
                                </div>
                            </motion.div>
                        )}
                    </AnimatePresence>
                </div>
                <div className="shrink-0 flex flex-col items-center justify-center gap-2.5" style={{ width: pw * 2 + 30 }}>
                    <div className="flex gap-3">
                        <button ref={pileRef} data-fx="off" onClick={() => userDraw('open')} aria-label="Draw from discard pile"
                            className={`relative rounded-[8px] border border-amber-200/45 bg-black/20 ${canDraw && pileTop ? 'rummy-pulse' : ''}`} style={{ width: pw + 8, height: pw * 1.4 + 8 }}>
                            {pileUnder && <div className="absolute" style={{ left: 2, top: 4, transform: 'rotate(-6deg)' }}><PlayingCard card={pileUnder} wr={WR} w={pw} /></div>}
                            {pileTop && (
                                <motion.div key={pileTop.id} initial={{ scale: 1.1, rotate: 4 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 500, damping: 20 }}
                                    className="absolute left-1 top-1" style={{ filter: 'drop-shadow(0 4px 4px rgba(0,0,0,0.45))' }}>
                                    <PlayingCard card={pileTop} wr={WR} w={pw} bounty={isBounty(pileTop)} />
                                </motion.div>
                            )}
                        </button>
                        <button ref={deckRef} data-fx="off" onClick={() => userDraw('closed')} aria-label="Draw from closed deck"
                            className={`relative rounded-[8px] border border-amber-200/45 bg-black/20 ${canDraw ? 'rummy-pulse' : ''}`} style={{ width: pw + 8, height: pw * 1.4 + 8 }}>
                            {[3, 2, 1, 0].map((o) => (
                                <div key={o} className="absolute" style={{ left: 4 - o * 1.2, top: 4 - o * 1.2, filter: o === 3 ? 'drop-shadow(0 4px 4px rgba(0,0,0,0.5))' : undefined }}>
                                    <CardBack w={pw} />
                                </div>
                            ))}
                            <span className="absolute -bottom-2 -right-2 min-w-[24px] h-[18px] px-1 rounded-full bg-black/75 border border-white/20 text-[10px] font-black grid place-items-center">{g.deck.length}</span>
                        </button>
                    </div>
                    <button onClick={sortHand} className="w-full max-w-[150px] min-h-[38px] rounded-2xl font-extrabold text-[14px] text-emerald-950 bg-gradient-to-b from-lime-200 to-emerald-500 border border-lime-100/70 shadow-[0_3px_0_rgba(0,0,0,0.3),inset_0_1px_0_rgba(255,255,255,0.6)] active:translate-y-[2px] flex items-center justify-center gap-1.5">
                        <ArrowDownUp size={15} /> Sort
                    </button>
                    {rightOpps.length > 0 && <div ref={chipRef}><ChipBadge chips={chips} small /></div>}
                </div>
            </div>

            {/* bottom: me + hand + actions */}
            <div className="relative z-10 flex items-end gap-2 pl-3.5 pr-3.5 pb-3" style={{ height: ch + LIFT + 14 }}>
                <div className="shrink-0 flex flex-col items-center pb-0.5" style={{ width: AW }}>
                    <div ref={meRef} className={`relative grid place-items-center rounded-full ${clockOn ? 'rummy-breathe' : ''}`} style={{ width: AW * 0.66 + 10, height: AW * 0.66 + 10 }}>
                        <TurnClock active={clockOn} startMs={g.turnStart} secs={TURN_SECS} size={AW * 0.66 + 10} onTick={tickSound} />
                        <Avatar p={meP} size={AW * 0.66} level={me.level} />
                    </div>
                    <div ref={ptsRef} className="mt-1 w-full rounded-xl bg-gradient-to-b from-[#4a2c16]/90 to-[#2a170b]/90 border border-[#f3d9a4]/25 text-center leading-tight py-0.5">
                        <div className="text-[11px] font-bold truncate px-1">{meP.name}</div>
                        <div className={`text-[15px] font-black tabular-nums ${myPts > 60 ? 'text-amber-300' : 'text-emerald-300'}`}>{myPts}</div>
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
                        handRef={setHandEl} groups={g.myGroups} cmap={cmap} wr={WR} L={L} width="100%" height={ch + LIFT}
                        lift={LIFT} selected={selected} hidden={g.hidden} glowId={g.lastDrawnId} drag={drag} onCardDown={onCardDown} isBounty={b.by == null ? isBounty : null}
                        strip={(gi) => (gcards[gi] && gcards[gi].length >= 3 && analyzeMeld(gcards[gi]) ? 'linear-gradient(90deg,#4ade80,#16a34a)' : null)}
                        footer={(gr, gi, sp) => {
                            const cards = gcards[gi];
                            if (!cards || cards.length < 3 || !analyzeMeld(cards)) return null;
                            const room = meP.hand.length - cards.length >= 1;
                            if (!canPlay || !room) return null;
                            const w = Math.min(sp.x1 - sp.x0 - 4, Math.max(48, cw * 1.15));
                            return (
                                <motion.button initial={{ y: 8, opacity: 0 }} animate={{ y: 0, opacity: 1 }} data-fx="off"
                                    onPointerDown={(e) => e.stopPropagation()} onClick={() => layGroup(gi)} aria-label="Lay this meld"
                                    className="absolute z-[70] h-[30px] rounded-t-xl rounded-b-md grid place-items-center text-emerald-950 bg-gradient-to-b from-lime-200 to-emerald-500 border border-lime-50/90 shadow-[0_3px_10px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.7)] overflow-hidden"
                                    style={{ left: sp.x0 + (sp.x1 - sp.x0 - w) / 2, width: w, top: LIFT + ch - 32 }}>
                                    <span className="rummy-shine" />
                                    <ChevronUp size={22} strokeWidth={3} className="rummy-bob" />
                                </motion.button>
                            );
                        }}
                    />
                </div>
                <div className="shrink-0 flex flex-col gap-2 pb-0.5 w-[92px]">
                    <button onClick={groupSelected} disabled={selected.length < 2}
                        className={`h-11 rounded-xl flex items-center justify-center gap-1.5 text-[12px] font-bold border ${selected.length < 2 ? 'opacity-40 bg-white/5 border-white/10' : 'bg-white/10 border-white/20 active:scale-95'}`}>
                        <Layers size={15} /> Group
                    </button>
                    <button onClick={() => userDiscard(selected[0])} disabled={!canPlay || selected.length !== 1}
                        className={`h-11 rounded-xl font-extrabold text-[14px] bg-gradient-to-b from-amber-200 to-amber-500 text-amber-950 shadow-[0_3px_0_rgba(0,0,0,0.3),inset_0_1px_0_rgba(255,255,255,0.6)] ${!canPlay || selected.length !== 1 ? 'opacity-40' : 'active:translate-y-[2px]'} ${canPlay && meP.hand.length === 1 ? 'rummy-pulse' : ''}`}>
                        Discard
                    </button>
                </div>
            </div>

            <FlightLayer flights={flights} wr={WR} />
            <FxLayer fx={fx} />

            {/* modals */}
            <AnimatePresence>
                {modal && (
                    <motion.div key={modal.type} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                        className="absolute inset-0 z-50 grid place-items-center bg-black/60 p-4">
                        {modal.type === 'leave' && (
                            <motion.div initial={{ scale: 0.92 }} animate={{ scale: 1 }} className="w-full max-w-sm rounded-3xl p-5 bg-gradient-to-b from-[#16452f] to-[#0a2618] border border-[#f3d9a4]/25 shadow-2xl">
                                <div className="font-display font-extrabold text-xl">Leave the table?</div>
                                <div className="mt-2 text-[13px] text-emerald-100/85">You'll lose this round's entry ({tier.entry} practice chips).</div>
                                <div className="mt-4 flex gap-2">
                                    <button onClick={() => setModal(null)} className="flex-1 py-3 rounded-2xl bg-white/10 border border-white/15 font-bold">Stay</button>
                                    <button onClick={() => { roundRef.current++; onExit(); }} className="flex-1 py-3 rounded-2xl font-extrabold bg-gradient-to-b from-rose-400 to-rose-600 shadow-lg">Leave</button>
                                </div>
                            </motion.div>
                        )}
                        {modal.type === 'rules' && <MeldRules onClose={() => setModal(null)} />}
                    </motion.div>
                )}
            </AnimatePresence>

            <HowToCard open={howto} title="Meld Rummy"
                lines={[
                    ['Draw', 'tap the closed deck or the open card on your turn.'],
                    ['Lay melds', 'sets (7♥ 7♠ 7♦) or runs (5♥ 6♥ 7♥) — tap the green ▲ under a group. After your first meld, tap a table meld to add cards.'],
                    ['Play out', 'first to get rid of every card wins; the last card goes on the discard pile. ⭐ Put the Bounty card on the table first for bonus chips!'],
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
                subtitle={summary ? `${summary.how === 'out' ? 'Played out every card' : 'Deck limit — fewest points wins'} · ${tier.name}` : ''}
                delta={summary?.delta || 0} xp={summary?.xp || 0} trophies={summary?.trophies || 0}
                levelUp={summary?.levelsGained || 0} level={me.level}
                extras={summary?.bountyWon ? [`Bounty +${summary.bountyWon}`] : []}
                onHome={() => { roundRef.current++; onExit(); }} onLobby={onLeave} onNext={nextRound} nextOk={chips >= tier.entry}
                nextLabel={chips < tier.entry ? 'Need chips — lobby' : `Next round · ${tier.entry}`}>
                {summary && summary.rows.map((r, i) => (
                    <div key={i} className={`flex items-center gap-2.5 px-2.5 py-1.5 border-b border-white/5 last:border-0 ${r.winner ? 'bg-amber-300/10' : ''}`}>
                        <Avatar p={r} size={28} />
                        <div className="w-[78px] shrink-0 min-w-0">
                            <div className="text-[12px] font-bold truncate">{r.name}{r.bounty ? ' ⭐' : ''}</div>
                            <div className={`text-[10px] font-semibold ${r.winner ? 'text-amber-300' : 'text-emerald-100/60'}`}>{r.winner ? 'Winner' : `${r.cards.length} card${r.cards.length === 1 ? '' : 's'} left`}</div>
                        </div>
                        <div className="flex-1 min-w-0">{r.cards.length > 0 && <MiniGroups groups={[r.cards]} wr={WR} w={20} />}</div>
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

const R = (r, s) => ({ id: `r${r}${s}`, r, s });
const RULE_DEMO = {
    set: [R(13, 'H'), R(13, 'C'), R(13, 'S')],
    seq: [R(6, 'H'), R(7, 'H'), R(8, 'H')],
    joker: [R(5, 'S'), R(6, 'S'), { id: 'jdemo', r: 0, s: 'X', joker: true }],
};

export function MeldRules({ onClose }) {
    const rows = [
        ['Aim of the game', 'Be the first to play out all your cards. Your very last card must go on the discard pile.', null],
        ['Melds', 'A set is 3 or 4 cards of the same rank in different suits. A sequence is 3 or more cards in a row of one suit (A can be low or high, but not K-A-2). Every meld needs at least 2 real cards.', [RULE_DEMO.set, RULE_DEMO.seq]],
        ['Your turn', 'Draw from the closed deck or the discard pile, lay melds with the green ^ button under them, add cards, then discard one card.', null],
        ['Add to a meld', 'Once you have laid at least one meld, select a card and tap any meld on the table (yours or an opponent\'s) to add it.', null],
        ['Jokers', 'Jokers fill gaps. Select the real card a table joker stands for and tap that meld to swap — you must use the joker the same turn. Undo takes back this turn\'s moves.', [RULE_DEMO.joker]],
        ['⭐ Bounty card', 'Each round one card is the Bounty (shown at the top). The first player to put it on the table — in a meld, added to one, or swapped for a joker — wins half the entry as bonus chips.', null],
        ['Card values', 'Cards left in hand when someone wins count against you: 2–10 face value, J/Q/K 10, A 11, Joker 20.', null],
    ];
    return (
        <motion.div initial={{ scale: 0.94 }} animate={{ scale: 1 }}
            className="relative w-full max-w-[620px] max-h-full overflow-y-auto no-scrollbar rounded-3xl p-4 bg-gradient-to-b from-[#1d1410] to-[#0f0a08] border border-[#f3d9a4]/25 shadow-2xl">
            <button onClick={onClose} className="absolute right-3 top-3 w-9 h-9 rounded-full grid place-items-center bg-rose-500/90" aria-label="Close"><X size={16} /></button>
            <div className="font-display font-extrabold text-xl text-[#f3d9a4]">Meld Rummy rules</div>
            <div className="mt-2 grid sm:grid-cols-2 gap-2">
                {rows.map(([t, d, demo]) => (
                    <div key={t} className="rounded-2xl bg-white/5 border border-white/10 p-3">
                        <div className="font-bold text-[13px] text-amber-200">{t}</div>
                        <div className="text-[12px] text-white/80 mt-0.5 leading-snug">{d}</div>
                        {demo && <div className="mt-1"><MiniGroups groups={demo} wr={WR} w={26} /></div>}
                    </div>
                ))}
            </div>
            <div className="mt-2 text-center text-[10px] text-white/45">Practice game — play chips only, no real money</div>
        </motion.div>
    );
}
