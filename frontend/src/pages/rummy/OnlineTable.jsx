import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Layers, ArrowDownUp, ChevronLeft, ChevronRight, X, Copy, Check, Bot, Play, UserPlus, WifiOff, Crown, Wand2, BookOpen, Mic, MicOff, Share2, Volume2, VolumeX } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

import { reportGame } from '../../utils/rewards';
import { rsfx } from './sfx';
import { isJoker, checkDeclaration, groupsDeadwood, orderGroup, sortGroups, rankLabel, autoArrange, groupKind, declareProgress } from './engine';
import { PlayingCard, CardBack } from './Cards';
import {
    LandscapeStage, FlightLayer, FxLayer, TimerRing, TurnClock, Avatar, HandFan, MiniGroups, BountyPill, RoundEndCard, CoachBar,
} from './common';
import { useStage, useGeom, inRect, useFlights, useFx, handLayout, reorderDrop, useCardDrag, sleep, useElSize, clamp, meldFrame } from './stage';
import { IndianRules } from './IndianTable';
import { useVoiceRelay } from './voice';
import { forgetActiveRoom } from '../../utils/activeRoom';

// the table you're seated at survives the app being closed: Home offers 'Rejoin'
export const ACTIVE_TABLE_KEY = 'sv_rummy_table';
const rememberTable = () => { /* the active room is remembered app-wide (utils/activeRoom) */ };
const forgetTable = () => { forgetActiveRoom(); try { localStorage.removeItem(ACTIVE_TABLE_KEY); } catch { /* ignore */ } };

// invite a friend anywhere: native share sheet when available, otherwise WhatsApp
function shareInvite(code, host) {
    const text = `${host ? `${host} invited you to` : 'Join'} a Rummy table on SV Game Zone! ♠️♥️\n\nOpen the app → Join a room → enter code: ${code}`;
    if (navigator.share) { navigator.share({ title: 'SV Game Zone Rummy', text }).catch(() => {}); return; }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
}


// ── 13-card rummy with friends (server-authoritative; this only renders + sends intents) ──
const quiet = { haptic: false, shakeScreen: false };
const tickSound = () => rsfx('tick', quiet);
const LABEL = {
    pure: { long: 'Pure sequence ✓', short: 'Pure seq ✓', cls: 'bg-emerald-400/90 text-emerald-950' },
    seq: { long: 'Sequence', short: 'Sequence', cls: 'bg-sky-400/90 text-sky-950' },
    set: { long: 'Set', short: 'Set', cls: 'bg-amber-300/90 text-amber-950' },
    invalid: { long: 'Not a meld', short: 'Not a meld', cls: 'bg-black/55 text-rose-200 border border-rose-300/30' },
    almostSeq: { long: '1 card to sequence', short: '+1 → seq', cls: 'bg-sky-950/80 text-sky-200 border border-sky-300/40' },
    almostSet: { long: '1 card to set', short: '+1 → set', cls: 'bg-amber-950/80 text-amber-200 border border-amber-300/40' },
    loose: { long: 'Loose', short: 'Loose', cls: 'bg-black/45 text-white/70 border border-white/15' },
};
const face = (s) => {
    const a = s?.avatar;
    const avatar = a && (/^a\d+$/.test(a) || [...a].length <= 2) ? a : (String(s?.name || '?').trim().charAt(0).toUpperCase() || '🙂');
    return { ...s, avatar, color: s?.color || '#facc15' };
};

function Tool({ icon, label, onClick, disabled }) {
    return (
        <button onClick={onClick} disabled={disabled} aria-label={label}
            className={`w-[36px] h-[38px] rounded-xl grid place-items-center border ${disabled ? 'opacity-40 bg-white/5 border-white/10' : 'bg-white/10 border-white/20 active:scale-95'}`}>
            {React.createElement(icon, { size: 16 })}
        </button>
    );
}
function Act({ label, tone, onClick, disabled, pulse }) {
    return (
        <button onClick={onClick} disabled={disabled}
            className={`flex-1 h-[42px] rounded-xl font-extrabold text-[13px] bg-gradient-to-b ${tone === 'rose' ? 'from-rose-400 to-rose-600 text-white' : tone === 'amber' ? 'from-amber-200 to-amber-500 text-amber-950' : 'from-emerald-200 to-emerald-500 text-emerald-950'} shadow-[0_3px_0_rgba(0,0,0,0.3),inset_0_1px_0_rgba(255,255,255,0.5)] ${disabled ? 'opacity-40' : 'active:translate-y-[2px]'} ${pulse && !disabled ? 'rummy-pulse' : ''}`}>
            {label}
        </button>
    );
}

export default function OnlineTable(props) {
    return (
        <LandscapeStage>
            <OnlineInner {...props} />
        </LandscapeStage>
    );
}

function OnlineInner({ socket, user, roomCode, onLeaveHome, onLeaveLobby }) {
    const { H } = useStage();
    const geom = useGeom();
    const center = geom.center;
    const myId = user?.id;
    const [v, setV] = useState(null);
    const [groups, setGroups] = useState([]);
    const [selected, setSelected] = useState([]);
    const [hidden, setHidden] = useState(() => new Set());
    const [dealing, setDealing] = useState(false);
    const [modal, setModal] = useState(null);
    const [toast, setToast] = useState(null);
    const [banner, setBanner] = useState(null);
    const [copied, setCopied] = useState(false);
    const [smartNext, setSmartNext] = useState(true);
    const autoRef = useRef(true);
    const voiceErr = useRef(null);
    const voice = useVoiceRelay(socket, roomCode, myId, (m) => voiceErr.current?.(m));
    const { flights, fly, clearFlights } = useFlights();
    const { fx, burst } = useFx();
    const [handEl, setHandEl] = useState(null);
    const handSize = useElSize(handEl);
    const handElRef = useRef(null);
    useEffect(() => { handElRef.current = handEl; }, [handEl]);
    const deckRef = useRef(null);
    const pileRef = useRef(null);
    const meRef = useRef(null);
    const seatRefs = useRef({});
    const lastSeq = useRef(0);
    const lastRound = useRef(0);
    const reported = useRef(0);
    const groupsRef = useRef([]);
    const toastT = useRef(null);
    const vRef = useRef(null);
    const exitRef = useRef({ onLeaveHome, onLeaveLobby });
    useEffect(() => { exitRef.current = { onLeaveHome, onLeaveLobby }; });

    const cw = Math.round(clamp(H * 0.215, 48, 96)); // bigger cards
    const LIFT = 14;
    const pw = Math.round(clamp(H * 0.15, 40, 70));
    const AW = Math.round(clamp(H * 0.2, 66, 104));
    const TB = Math.round(clamp(H * 0.19, 60, 90));

    const showToast = useCallback((text) => {
        clearTimeout(toastT.current);
        setToast({ text, id: Date.now() });
        toastT.current = setTimeout(() => setToast(null), 2400);
    }, []);
    const showBanner = useCallback((text, tone = 'gold') => {
        const id = Date.now() + Math.random();
        setBanner({ text, tone, id });
        setTimeout(() => setBanner((b) => (b && b.id === id ? null : b)), 1600);
    }, []);
    const hide = (id, on) => setHidden((h) => { const n = new Set(h); if (on) n.add(id); else n.delete(id); return n; });
    const setG = (g) => { groupsRef.current = g; setGroups(g); };
    const seatEl = (id) => (id === myId ? meRef.current : seatRefs.current[id]);
    const nameOf = (vv, id) => (vv.seats.find((s) => s.id === id) || {}).name || 'Player';

    // ── animate server events ───────────────────────────────────
    const animate = async (vv, ev) => {
        if (ev.type === 'deal') {
            setDealing(true);
            clearFlights();
            rsfx('deal', { haptic: false });
            const order = vv.seats.filter((s) => s.status === 'active');
            const ps = [];
            for (let k = 0; k < 13; k++) {
                for (const s of order) {
                    ps.push(fly(center(deckRef.current), center(s.id === myId ? handElRef.current : seatEl(s.id)), null, false, 0.3, 34));
                    await sleep(order.length > 4 ? 22 : 34);
                }
            }
            await Promise.all(ps);
            setDealing(false);
            rsfx('mark', quiet);
            showBanner(`Wild joker: ${vv.cut?.joker ? 'A (joker cut)' : rankLabel(vv.wr)}`);
            return;
        }
        if (ev.type === 'draw') {
            const from = center(ev.src === 'open' ? pileRef.current : deckRef.current);
            rsfx('pop', quiet);
            if (ev.seat === myId) {
                const drawn = vv.hand.find((c) => !groupsRef.current.flat().includes(c.id)) || null;
                if (!drawn) return;
                hide(drawn.id, true);
                await sleep(30);
                const L = handLayout(groupsRef.current, handElRef.current ? handElRef.current.clientWidth : 400, cw);
                const hr = geom.rect(handElRef.current);
                const it = L.items[drawn.id];
                const to = hr && it ? { x: hr.left + it.x + L.cw / 2, y: hr.top + LIFT + L.ch / 2 } : center(handElRef.current);
                await fly(from, to, drawn, true, 0.4, L.cw);
                hide(drawn.id, false);
            } else {
                await fly(from, center(seatEl(ev.seat)), ev.card, !!ev.card, 0.4, 36);
            }
            return;
        }
        if (ev.type === 'discard' || ev.type === 'declare') {
            if (ev.card && ev.seat !== myId) {
                hide(ev.card.id, true);
                rsfx('place', quiet);
                await fly(center(seatEl(ev.seat)), center(pileRef.current), ev.card, true, 0.38, pw);
                hide(ev.card.id, false);
            } else if (ev.card && ev.seat === myId && ev.auto) {
                showToast('Time up — auto play');
            }
            if (ev.type === 'declare') {
                if (ev.valid) { rsfx('combo'); burst(center(seatEl(ev.seat)), { n: 24, spread: 100 }); showBanner(ev.seat === myId ? 'Valid declaration!' : `${nameOf(vv, ev.seat)} declared!`); }
                else { rsfx('error'); showBanner(ev.seat === myId ? 'Invalid declaration · 80 pts' : `${nameOf(vv, ev.seat)}: wrong show (80)`, 'red'); if (ev.seat === myId && ev.reason) showToast(ev.reason); }
            }
            return;
        }
        if (ev.type === 'drop') {
            const who = ev.seat === myId ? 'You' : nameOf(vv, ev.seat);
            showBanner(ev.why === 'left' ? `${who} left the table` : ev.why === 'offline' ? `${who} dropped (offline)` : `${who} dropped`, 'plain');
            rsfx('tap', quiet);
        }
    };

    const onState = (vv) => {
        const prev = vRef.current;
        vv.localStart = Date.now() - Math.max(0, vv.turnSecs * 1000 - vv.turnLeft);
        vRef.current = vv;
        // auto-arrange (default): hand is always grouped into melds; manual arranging pauses it
        const ids = new Set(vv.hand.map((c) => c.id));
        let g;
        if (vv.round !== lastRound.current || !prev || !groupsRef.current.length) {
            lastRound.current = vv.round;
            autoRef.current = true;
            g = vv.hand.length ? autoArrange(vv.hand, vv.wr) : [];
        } else if (autoRef.current) {
            g = vv.hand.length ? autoArrange(vv.hand, vv.wr) : [];
        } else {
            g = groupsRef.current.map((gr) => gr.filter((id) => ids.has(id))).filter((gr) => gr.length);
            const known = new Set(g.flat());
            const fresh = vv.hand.filter((c) => !known.has(c.id)).map((c) => c.id);
            if (fresh.length) g = [...g, fresh];
        }
        const ev = vv.event;
        const isNew = ev && ev.seq > lastSeq.current;
        if (isNew) lastSeq.current = ev.seq;
        setSelected((s) => s.filter((id) => ids.has(id)));
        if (isNew) animate(vv, ev);
        setG(g);
        setV(vv);
        if (prev && prev.turn !== vv.turn && vv.turn === myId && vv.phase === 'play') rsfx('turn', { shakeScreen: false });
        if (vv.phase === 'over' && vv.results && reported.current !== vv.results.round) {
            reported.current = vv.results.round;
            const won = vv.results.winnerId === myId;
            const inRound = vv.results.rows.some((r) => r.id === myId);
            if (inRound) {
                reportGame(won ? 'win' : 'lose');
                rsfx(won ? 'win' : 'lose');
            }
        }
    };
    useEffect(() => { voiceErr.current = showToast; });
    const onStateRef = useRef(onState);
    useEffect(() => { onStateRef.current = onState; });

    useEffect(() => {
        if (!socket || !roomCode || !myId) return undefined;
        const st = (vv) => onStateRef.current(vv);
        const er = (m) => { rsfx('error', quiet); showToast(String(m)); };
        const gone = () => { forgetTable(); exitRef.current.onLeaveLobby(); };
        const hello = () => { rememberTable(roomCode); socket.emit('rummyHello', { roomCode, userId: myId }); };
        socket.on('rummyState', st);
        socket.on('rummyError', er);
        socket.on('rummyGone', gone);
        socket.on('connect', hello);
        hello();
        return () => {
            socket.off('rummyState', st);
            socket.off('rummyError', er);
            socket.off('rummyGone', gone);
            socket.off('connect', hello);
            clearTimeout(toastT.current);
        };
    }, [socket, roomCode, myId, showToast]);

    // ── intents ─────────────────────────────────────────────────
    const send = (ev, extra = {}) => socket.emit(ev, { roomCode, userId: myId, ...extra });
    const meSeat = v ? v.seats.find((s) => s.id === myId) : null;
    const myTurn = !!v && v.phase === 'play' && v.turn === myId && meSeat && meSeat.status === 'active' && !dealing;
    const canDraw = myTurn && v.step === 'draw';
    const canDiscard = myTurn && v.step === 'discard';
    const isBounty = (c) => !!(v && v.bounty && c && !c.joker && c.r === v.bounty.r && c.s === v.bounty.s);

    const userDraw = (src) => {
        if (!v || v.phase !== 'play') return;
        if (!myTurn) { if (meSeat && meSeat.status === 'active') showToast(v.turn === myId ? 'Wait a moment…' : `Waiting for ${nameOf(v, v.turn)}`); return; }
        if (!canDraw) { showToast('You already picked — now discard a card'); return; }
        const top = v.open[v.open.length - 1];
        if (src === 'open' && (!top || isJoker(top, v.wr))) { if (top) showToast("Jokers can't be picked from the open pile"); return; }
        send('rummyDraw', { src });
    };
    const flyOut = (id) => {
        const card = v.hand.find((c) => c.id === id);
        if (!card) return;
        const from = center(document.querySelector(`[data-rcard="${id}"]`));
        hide(id, true);
        rsfx('place', { shakeScreen: false });
        fly(from, center(pileRef.current), card, true, 0.36, pw).then(() => hide(id, false));
    };
    const userDiscard = (id) => {
        if (!canDiscard || !id) return;
        if (id === v.drawnOpenId) { showToast("You can't discard the card you just picked from the open pile"); rsfx('error', quiet); return; }
        setSelected([]);
        flyOut(id);
        send('rummyDiscard', { cardId: id });
    };
    const myGroupCards = (excludeId) => {
        const m = Object.fromEntries((v?.hand || []).map((c) => [c.id, c]));
        return groups.map((gr) => gr.filter((id) => id !== excludeId && m[id]).map((id) => m[id])).filter((gr) => gr.length);
    };
    let readyId = null;
    if (canDiscard) {
        for (const id of groups.flat()) {
            if (id === v.drawnOpenId) continue;
            if (checkDeclaration(myGroupCards(id), v.wr).valid) { readyId = id; break; }
        }
    }
    const openDeclare = () => {
        if (!canDiscard) return;
        const fid = selected.length === 1 ? selected[0] : readyId;
        if (!fid) { showToast('Tap the card to finish with (it goes to the pile), then Declare'); return; }
        if (fid === v.drawnOpenId) { showToast("You can't finish with the card you just picked"); return; }
        setModal({ type: 'declare', finishId: fid });
    };
    const doDeclare = (fid) => {
        setModal(null);
        const gs = myGroupCards(fid).map((g) => g.map((c) => c.id));
        flyOut(fid);
        send('rummyDeclare', { finishId: fid, groups: gs });
    };
    const leave = (home) => {
        forgetTable();
        send('rummyLeave');
        if (home) exitRef.current.onLeaveHome(); else exitRef.current.onLeaveLobby();
    };
    const copyCode = () => {
        try { navigator.clipboard.writeText(roomCode); } catch { /* ignore */ }
        setCopied(true);
        setTimeout(() => setCopied(false), 1400);
    };

    // ── arranging ───────────────────────────────────────────────
    const toggleSelect = (id) => { setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id])); rsfx('tap', quiet); };
    const sortHand = () => {
        if (!v || !v.hand.length) return;
        if (autoRef.current && smartNext) {
            autoRef.current = false;
            setG(sortGroups(v.hand, v.wr));
            showToast('Sorted by suit · tap ✨ again to auto-arrange');
        } else {
            autoRef.current = true;
            setG(autoArrange(v.hand, v.wr));
            showToast('Auto-arrange on: melds grouped for you');
        }
        setSmartNext((x) => !x);
        setSelected([]);
        rsfx('mark', { shakeScreen: false });
    };
    const pauseAuto = () => { if (autoRef.current) { autoRef.current = false; showToast('Auto-arrange paused · tap ✨ to turn it back on'); } };
    const groupSelected = () => {
        if (selected.length < 2) { showToast('Tap 2 or more cards, then Group'); return; }
        const sel = new Set(selected);
        const m = Object.fromEntries(v.hand.map((c) => [c.id, c]));
        const firstGi = groups.findIndex((gr) => gr.some((id) => sel.has(id)));
        const picked = groups.flat().filter((id) => sel.has(id) && m[id]);
        const ordered = orderGroup(picked.map((id) => m[id]), v.wr).map((c) => c.id);
        const rest = groups.map((gr) => gr.filter((id) => !sel.has(id)));
        rest.splice(Math.max(0, firstGi), 0, ordered);
        pauseAuto();
        setG(rest.filter((gr) => gr.length));
        setSelected([]);
        rsfx('mark', { shakeScreen: false });
    };
    const moveSel = (dir) => {
        if (selected.length !== 1) { showToast('Tap one card to move it'); return; }
        const id = selected[0];
        const gs = groups.map((gr) => gr.slice());
        const gi = gs.findIndex((gr) => gr.includes(id));
        if (gi < 0) return;
        const k = gs[gi].indexOf(id);
        if (dir < 0) {
            if (k > 0) [gs[gi][k - 1], gs[gi][k]] = [gs[gi][k], gs[gi][k - 1]];
            else if (gi > 0) { gs[gi].splice(k, 1); gs[gi - 1].push(id); } else return;
        } else if (k < gs[gi].length - 1) [gs[gi][k + 1], gs[gi][k]] = [gs[gi][k], gs[gi][k + 1]];
        else if (gi < gs.length - 1) { gs[gi].splice(k, 1); gs[gi + 1].unshift(id); } else return;
        pauseAuto();
        setG(gs.filter((gr) => gr.length));
        rsfx('move', quiet);
    };
    const { drag, onCardDown } = useCardDrag({
        enabled: (id) => !!vRef.current && vRef.current.phase === 'play' && !dealing && !hidden.has(id),
        onTap: toggleSelect,
        onDrop: (id, p) => {
            if (inRect(p, geom.rect(pileRef.current), 26)) {
                if (canDiscard) { userDiscard(id); return; }
                showToast(myTurn ? 'Pick a card first, then discard' : 'Wait for your turn to discard');
            }
            const hr = geom.rect(handElRef.current);
            if (!hr) return;
            const L = handLayout(groupsRef.current, handSize.w || 400, cw);
            const next = reorderDrop(groupsRef.current, id, p.x - hr.left, L);
            if (JSON.stringify(next) !== JSON.stringify(groupsRef.current)) pauseAuto();
            setG(next);
            rsfx('move', quiet);
        },
    });

    // ── view ────────────────────────────────────────────────────
    if (!v) {
        return (
            <div className="relative w-full h-full grid place-items-center">
                <div className="flex flex-col items-center gap-3">
                    <div className="w-10 h-10 rounded-full border-4 border-amber-200/30 border-t-amber-300 animate-spin" />
                    <div className="text-[13px] font-bold text-emerald-50/80">Joining table {roomCode}…</div>
                    <button onClick={() => leave(false)} className="px-4 py-2 rounded-xl bg-black/35 border border-white/15 text-[12px] font-bold">Cancel</button>
                </div>
            </div>
        );
    }
    const isHost = v.hostId === myId;
    const codePill = (
        <button onClick={copyCode} className="flex items-center gap-1.5 h-[30px] px-3 rounded-full bg-black/40 border border-amber-200/35 font-mono font-black text-[13px] tracking-[0.2em] text-amber-100">
            {roomCode} {copied ? <Check size={14} className="text-emerald-300" /> : <Copy size={13} className="opacity-70" />}
        </button>
    );

    const micBtn = (
        <span className="flex items-center gap-1.5">
        <button onClick={voice.toggleMic} data-fx="off" aria-label={voice.micOn ? 'Mute microphone' : 'Turn on microphone'}
            className={`relative h-[30px] px-2.5 rounded-full border flex items-center gap-1 text-[11px] font-black ${voice.micOn ? 'bg-emerald-500/90 border-emerald-200 text-emerald-950' : 'bg-black/40 border-white/20 text-white/85'}`}>
            {voice.micOn ? <Mic size={14} /> : <MicOff size={14} />} {voice.micOn ? (voice.talking[myId] ? 'Talking' : 'Mic on') : 'Voice'}
            {voice.micOn && voice.talking[myId] && <span className="absolute -inset-0.5 rounded-full border-2 border-emerald-300 animate-ping" />}
        </button>
        <button onClick={voice.toggleSpeaker} data-fx="off" aria-label={voice.speakerOn ? "Stop hearing friends' voices" : "Hear friends' voices"}
            className={`h-[30px] w-[30px] rounded-full border grid place-items-center ${voice.speakerOn ? 'bg-black/40 border-white/20 text-white/85' : 'bg-rose-500/30 border-rose-300/60 text-rose-100'}`}>
            {voice.speakerOn ? <Volume2 size={14} /> : <VolumeX size={14} />}
        </button>
        </span>
    );
    const talkRing = (id) => (voice.talking[id] ? { boxShadow: '0 0 0 3px #34d399, 0 0 16px 4px rgba(52,211,153,0.65)' } : undefined);

    if (v.phase === 'lobby') {
        const seatsLeft = v.maxSeats - v.seats.length;
        return (
            <div className="relative w-full h-full flex flex-col px-4 pt-3 pb-3">
                <div className="flex items-center gap-3">
                    <button onClick={() => leave(false)} className="p-2.5 rounded-xl bg-black/30 border border-white/15" aria-label="Leave"><ArrowLeft size={20} /></button>
                    <div className="flex-1 min-w-0">
                        <div className="font-display font-extrabold text-[18px] leading-tight">Rummy with friends</div>
                        <div className="text-[11px] text-emerald-100/70 font-semibold">13-card points · play chips only, no real money</div>
                    </div>
                    <div className="text-right">
                        <div className="text-[9px] font-black tracking-[0.25em] text-amber-200/70 mb-0.5">ROOM CODE · TAP TO COPY</div>
                        <div className="flex items-center gap-1.5 justify-end">{micBtn}{codePill}</div>
                    </div>
                </div>
                <div className="flex-1 min-h-0 grid place-items-center">
                    <div className="grid grid-cols-6 gap-2.5 w-full max-w-[680px]">
                        {Array.from({ length: v.maxSeats }, (_, i) => {
                            const s = v.seats[i];
                            if (!s) {
                                return (
                                    <div key={`e${i}`} className="aspect-[3/4] rounded-2xl border-2 border-dashed border-white/15 grid place-items-center text-white/35">
                                        <UserPlus size={22} />
                                    </div>
                                );
                            }
                            return (
                                <motion.div key={s.id} initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 380, damping: 18 }}
                                    className="relative aspect-[3/4] rounded-2xl bg-gradient-to-b from-black/30 to-black/50 border border-white/15 flex flex-col items-center justify-center gap-1.5 px-1">
                                    {s.id === v.hostId && <Crown size={16} className="absolute top-1.5 left-1.5 text-amber-300 fill-amber-300" />}
                                    {s.bot && isHost && (
                                        <button onClick={() => send('rummyRemoveBot', { botId: s.id })} aria-label="Remove bot" className="absolute top-1 right-1 w-7 h-7 rounded-full grid place-items-center bg-black/45"><X size={14} /></button>
                                    )}
                                    <span className="rounded-full transition-shadow" style={talkRing(s.id)}><Avatar p={face(s)} size={Math.min(52, H * 0.15)} dim={!s.connected} /></span>
                                    <div className="text-[12px] font-bold truncate max-w-full">{s.id === myId ? 'You' : s.name}</div>
                                    <div className="text-[10px] font-semibold text-emerald-200/70">{s.bot ? 'Bot' : s.connected ? 'Ready' : 'Offline'}</div>
                                </motion.div>
                            );
                        })}
                    </div>
                </div>
                <div className="flex items-center gap-2.5">
                    <div className="flex-1 text-[12px] text-emerald-50/75 font-semibold">
                        {isHost ? (v.seats.length < 2 ? 'Tap Invite friend to send the code on WhatsApp — or add a bot.' : `${v.seats.length} players at the table${seatsLeft ? ` · ${seatsLeft} seat${seatsLeft > 1 ? 's' : ''} free` : ''}`)
                            : `Waiting for ${nameOf(v, v.hostId)} to start…`}
                    </div>
                    <button onClick={() => shareInvite(roomCode, user?.name)} className="h-[44px] px-3.5 rounded-xl bg-gradient-to-b from-[#3ee07a] to-[#16a34a] text-white text-[13px] font-black flex items-center gap-1.5 shadow-[0_3px_0_#0f5f2c]"><Share2 size={16} /> Invite friend</button>
                    <button onClick={() => setModal({ type: 'rules' })} className="h-[44px] px-3 rounded-xl bg-black/30 border border-white/15 text-[12px] font-bold flex items-center gap-1.5"><BookOpen size={15} /> Rules</button>
                    {isHost && (
                        <>
                            <button onClick={() => send('rummyAddBot')} disabled={!seatsLeft} className={`h-[44px] px-3.5 rounded-xl bg-white/10 border border-white/20 text-[13px] font-bold flex items-center gap-1.5 ${!seatsLeft ? 'opacity-40' : ''}`}><Bot size={16} /> Add bot</button>
                            <button onClick={() => send('rummyStart')} disabled={v.seats.length < 2}
                                className={`relative overflow-hidden h-[44px] px-5 rounded-xl font-display font-black text-[15px] text-amber-950 bg-gradient-to-b from-amber-200 to-amber-500 shadow-[0_4px_0_#7c4a03] flex items-center gap-1.5 ${v.seats.length < 2 ? 'opacity-40' : 'active:translate-y-[2px]'}`}>
                                {v.seats.length >= 2 && <span className="rummy-shine" />}<Play size={16} className="fill-amber-950" /> Start
                            </button>
                        </>
                    )}
                </div>
                <AnimatePresence>
                    {toast && (
                        <motion.div key={toast.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                            className="absolute left-1/2 bottom-16 -translate-x-1/2 z-[80] px-3 py-1.5 rounded-full bg-black/80 border border-white/15 text-[12px] font-semibold whitespace-nowrap">{toast.text}</motion.div>
                    )}
                    {modal?.type === 'rules' && (
                        <motion.div key="rules" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 z-50 grid place-items-center bg-black/60 p-4">
                            <IndianRules onClose={() => setModal(null)} />
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>
        );
    }

    // ── table ───────────────────────────────────────────────────
    const wr = v.wr;
    const hand = v.hand;
    const cmap = Object.fromEntries(hand.map((c) => [c.id, c]));
    const shownGroups = dealing ? [] : groups;
    const L = handLayout(shownGroups, handSize.w || 400, cw);
    const groupsCards = myGroupCards();
    const myPts = groupsDeadwood(groupsCards, wr);
    const pileVisible = v.open.filter((c) => !hidden.has(c.id));
    const pileTop = pileVisible[pileVisible.length - 1];
    const pileUnder = pileVisible[pileVisible.length - 2];
    const meOut = !meSeat || meSeat.status !== 'active';
    const curSeat = v.seats.find((s) => s.id === v.turn);
    const clockOn = myTurn && !modal;
    let status;
    if (dealing) status = 'Dealing cards…';
    else if (v.phase === 'over') status = 'Round over';
    else if (meSeat && meSeat.status === 'waiting') status = 'You join from the next round — watching';
    else if (meOut) status = meSeat?.status === 'dropped' ? `You dropped (${meSeat.penalty} pts) — watching` : meSeat?.status === 'wrong' ? 'Wrong show (80 pts) — watching' : 'Watching';
    else if (myTurn) status = v.step === 'draw' ? 'Your turn — pick from the deck or open pile' : readyId ? 'Your hand is ready! Tap Declare' : 'Discard a card (or drag it to the pile)';
    else if (curSeat) status = `Waiting for ${curSeat.name}${curSeat.connected || curSeat.bot ? '' : ' (offline)'}…`;
    const opps = v.seats.filter((s) => s.id !== myId);
    const A = Math.round(TB * 0.5);
    const otherElapsed = Math.max(0, (v.turnSecs * 1000 - v.turnLeft) / 1000);

    const seat = (s) => {
        const active = v.phase === 'play' && v.turn === s.id && s.status === 'active' && !dealing;
        const out = s.status !== 'active';
        return (
            <div key={s.id} className="flex flex-col items-center w-[66px] shrink-0">
                <div ref={(el) => { seatRefs.current[s.id] = el; }} className={`relative grid place-items-center rounded-full ${active ? 'rummy-breathe' : ''}`} style={{ width: A + 10, height: A + 10 }}>
                    {active && <TimerRing key={`${v.turn}-${v.event?.seq}`} secs={v.turnSecs} size={A + 10} offset={otherElapsed} />}
                    <span className="rounded-full transition-shadow" style={talkRing(s.id)}><Avatar p={face(s)} size={A} dim={out || !s.connected} /></span>
                    <span className="absolute -bottom-1 -right-2 flex items-center">
                        <span className="relative"><CardBack w={17} /><span className="absolute inset-0 grid place-items-center text-[10px] font-black drop-shadow-[0_1px_1px_rgba(0,0,0,0.9)]">{s.count}</span></span>
                    </span>
                    {!s.connected && !s.bot && <span className="absolute -top-1 -left-1 w-5 h-5 rounded-full grid place-items-center bg-rose-500 border border-white/70"><WifiOff size={11} /></span>}
                    {s.id === v.hostId && <Crown size={13} className="absolute -top-2 left-1/2 -translate-x-1/2 text-amber-300 fill-amber-300" />}
                </div>
                <div className="mt-0.5 text-[11px] font-bold truncate max-w-full leading-tight">{s.name}</div>
                <div className={`text-[10px] font-semibold leading-tight ${out ? 'text-rose-300' : 'text-emerald-200/80'}`}>
                    {s.status === 'dropped' ? `Dropped ${s.penalty}` : s.status === 'wrong' ? 'Wrong show' : s.status === 'left' ? 'Left' : s.status === 'waiting' ? 'Next round' : `${s.total >= 0 ? '+' : ''}${s.total}`}
                </div>
            </div>
        );
    };
    const labelOf = (gr) => { const k = groupKind(gr, wr); return <span className={`mt-0.5 px-1 rounded text-[8px] font-black ${LABEL[k].cls}`}>{LABEL[k].short}</span>; };
    const R = v.results;
    const myRow = R ? R.rows.find((r) => r.id === myId) : null;

    return (
        <div className="relative w-full h-full flex flex-col">
            {/* top: back, opponents, code */}
            <div className="relative z-10 flex items-start gap-2 pl-3.5 pr-3.5 pt-2.5" style={{ height: TB }}>
                <button onClick={() => (v.phase === 'play' && !meOut ? setModal({ type: 'leave' }) : leave(false))} className="p-2.5 rounded-xl bg-black/30 border border-white/15 shrink-0" aria-label="Leave"><ArrowLeft size={20} /></button>
                <div className="flex-1 min-w-0 flex justify-center gap-1.5">{opps.map(seat)}</div>
                <div className="shrink-0 flex flex-col items-end gap-1">
                    <div className="flex items-center gap-1.5">
                        <button onClick={() => setModal({ type: 'rules' })} className="h-[30px] w-[30px] rounded-xl grid place-items-center bg-black/30 border border-white/15" aria-label="Rules"><BookOpen size={14} /></button>
                        {micBtn}{codePill}
                    </div>
                    {v.bounty && <BountyPill card={{ id: 'bounty', r: v.bounty.r, s: v.bounty.s }} bonus={30} wr={wr} />}
                </div>
            </div>

            {/* centre */}
            <div className="relative z-10 flex-1 min-h-0 flex items-center justify-center gap-8 px-3">
                <div className="absolute left-7 top-1/2 -translate-y-1/2 text-left pointer-events-none">
                    <div className="font-display font-black tracking-[0.3em] text-[12px] text-[#f3d9a4]/35">FRIENDS · ROUND {v.round}</div>
                    <div className="text-[10px] text-emerald-100/50 font-semibold mt-0.5">13-card points · play chips, no real money</div>
                </div>
                <div className="flex flex-col items-center">
                    <div className="relative" style={{ width: pw * 1.55, height: pw * 1.4 }}>
                        {v.cut && !dealing && (
                            <div className="absolute" style={{ left: 0, top: pw * 0.3, transform: 'rotate(-90deg)' }}>
                                <PlayingCard card={v.cut} wr={wr} w={Math.round(pw * 0.72)} />
                            </div>
                        )}
                        <button ref={deckRef} data-fx="off" onClick={() => userDraw('closed')} aria-label="Draw from closed deck"
                            className={`absolute right-0 top-0 rounded-[6px] ${canDraw ? 'rummy-pulse' : ''}`} style={{ width: pw, height: pw * 1.4 }}>
                            {[3, 2, 1, 0].map((o) => (
                                <div key={o} className="absolute" style={{ left: -o * 1.2, top: -o * 1.2 }}><CardBack w={pw} /></div>
                            ))}
                            <span className="absolute -bottom-2 -right-2 min-w-[22px] h-[18px] px-1 rounded-full bg-black/75 border border-white/20 text-[10px] font-black grid place-items-center">{v.deckCount}</span>
                        </button>
                    </div>
                    <span className="mt-2 px-2 py-0.5 rounded-full bg-black/40 text-[10px] font-black tracking-wider text-[#f3d9a4]">WILD {v.cut?.joker ? 'A' : rankLabel(wr)}</span>
                </div>
                <div className="flex flex-col items-center">
                    <button ref={pileRef} data-fx="off" onClick={() => userDraw('open')} aria-label="Draw from open pile"
                        className={`relative rounded-[6px] ${canDraw && pileTop && !isJoker(pileTop, wr) ? 'rummy-pulse' : ''}`} style={{ width: pw, height: pw * 1.4 }}>
                        <div className="absolute inset-0 rounded-[7px] border-2 border-dashed border-white/25" />
                        {pileUnder && <div className="absolute" style={{ transform: 'rotate(-7deg)', left: -2, top: 1 }}><PlayingCard card={pileUnder} wr={wr} w={pw} /></div>}
                        {pileTop && (
                            <motion.div key={pileTop.id} initial={{ scale: 1.1 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 20 }} className="absolute inset-0" style={{ rotate: 3 }}>
                                <PlayingCard card={pileTop} wr={wr} w={pw} bounty={isBounty(pileTop)} />
                            </motion.div>
                        )}
                    </button>
                    <span className="mt-2 px-2 py-0.5 rounded-full bg-black/40 text-[10px] font-black tracking-wider text-emerald-100/80">OPEN PILE</span>
                </div>
                <div className="absolute inset-x-0 bottom-1 text-center text-[12px] font-semibold text-emerald-50/90 drop-shadow pointer-events-none">
                    {!meOut && v.phase === 'play' && !dealing && <div className="mb-1"><CoachBar groups={groupsCards} progress={declareProgress(groupsCards, wr)} /></div>}
                    {status}
                </div>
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
            <div className="relative z-10 flex items-end gap-2 pl-3.5 pr-3.5 pb-3" style={{ height: L.ch + LIFT + 30 }}>
                <div className="shrink-0 flex flex-col items-center" style={{ width: AW }}>
                    <div ref={meRef} className={`relative grid place-items-center rounded-full ${clockOn ? 'rummy-breathe' : ''}`} style={{ width: AW * 0.66 + 10, height: AW * 0.66 + 10 }}>
                        <TurnClock active={clockOn} startMs={v.localStart} secs={v.turnSecs} size={AW * 0.66 + 10} onTick={tickSound} />
                        <Avatar p={face({ ...meSeat, avatar: user?.avatar || meSeat?.avatar, name: user?.name })} size={AW * 0.66} dim={meOut} />
                    </div>
                    <div className="mt-1 w-full rounded-xl bg-gradient-to-b from-[#4a2c16]/90 to-[#2a170b]/90 border border-[#f3d9a4]/25 text-center leading-tight py-0.5">
                        <div className="text-[11px] font-bold truncate px-1">You · {meSeat ? `${meSeat.total >= 0 ? '+' : ''}${meSeat.total}` : ''}</div>
                        <div className={`text-[15px] font-black tabular-nums ${meOut ? 'text-rose-300' : myPts === 0 ? 'text-emerald-300' : myPts > 50 ? 'text-amber-300' : 'text-white'}`}>{meOut ? meSeat?.penalty || 0 : myPts}</div>
                    </div>
                </div>
                <div className="relative flex-1 min-w-0 self-stretch">
                    <AnimatePresence>
                        {toast && (
                            <motion.div key={toast.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                                className="absolute left-1/2 -top-8 -translate-x-1/2 z-[80] px-3 py-1.5 rounded-full bg-black/80 border border-white/15 text-[12px] font-semibold whitespace-nowrap">{toast.text}</motion.div>
                        )}
                    </AnimatePresence>
                    <HandFan
                        handRef={setHandEl} groups={shownGroups} cmap={cmap} wr={wr} L={L} width="100%" height={L.ch + LIFT + 22}
                        lift={LIFT} selected={selected} hidden={hidden} glowId={null} drag={drag} onCardDown={onCardDown} isBounty={isBounty}
                        frameOf={(gr) => meldFrame(groupKind(gr.map((id) => cmap[id]).filter(Boolean), wr))}
                        footer={(gr, gi, sp) => {
                            if (gr.length < 2) return null;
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
                <div className="absolute right-3 bottom-full mb-1 z-20 flex flex-col gap-2 w-[164px]">
                    <div className="flex justify-between">
                        <Tool icon={smartNext ? Wand2 : ArrowDownUp} label={smartNext ? 'Auto-group' : 'Sort by suit'} onClick={sortHand} disabled={dealing || !hand.length} />
                        <Tool icon={Layers} label="Group" onClick={groupSelected} disabled={selected.length < 2} />
                        <Tool icon={ChevronLeft} label="Move left" onClick={() => moveSel(-1)} disabled={selected.length !== 1} />
                        <Tool icon={ChevronRight} label="Move right" onClick={() => moveSel(1)} disabled={selected.length !== 1} />
                    </div>
                    <div className="flex gap-2">
                        {myTurn && v.step === 'draw' && <Act label="Drop" tone="rose" onClick={() => setModal({ type: 'drop' })} />}
                        {myTurn && v.step === 'discard' && (
                            <>
                                <Act label="Discard" tone="amber" onClick={() => userDiscard(selected[0])} disabled={selected.length !== 1} />
                                <Act label="Declare" tone="emerald" onClick={openDeclare} pulse={!!readyId} />
                            </>
                        )}
                        {!myTurn && <div className="h-[42px]" />}
                    </div>
                </div>
            </div>

            <FlightLayer flights={flights} wr={wr} />
            <FxLayer fx={fx} />

            <AnimatePresence>
                {modal && (
                    <motion.div key={modal.type} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                        className="absolute inset-0 z-50 grid place-items-center bg-black/60 p-4">
                        {modal.type === 'rules' ? <IndianRules onClose={() => setModal(null)} /> : (
                            <motion.div initial={{ scale: 0.92 }} animate={{ scale: 1 }}
                                className="w-full max-w-md max-h-full overflow-y-auto no-scrollbar rounded-3xl p-4 bg-gradient-to-b from-[#16452f] to-[#0a2618] border border-[#f3d9a4]/25 shadow-2xl">
                                {modal.type === 'declare' && (() => {
                                    const gs = myGroupCards(modal.finishId);
                                    const chk = checkDeclaration(gs, wr);
                                    const fin = cmap[modal.finishId];
                                    return (
                                        <>
                                            <div className="font-display font-extrabold text-xl">Declare your hand?</div>
                                            <div className="mt-1 text-[12px] text-emerald-100/80 flex items-center gap-2">
                                                Finish card {fin && <span className="inline-block align-middle"><PlayingCard card={fin} wr={wr} w={20} /></span>} goes to the pile.
                                            </div>
                                            <div className="mt-2 rounded-2xl bg-black/25 p-2"><MiniGroups groups={gs} wr={wr} w={26} label={labelOf} /></div>
                                            <div className={`mt-2 text-[13px] font-bold ${chk.valid ? 'text-emerald-300' : 'text-rose-300'}`}>
                                                {chk.valid ? 'Your groups look valid ✓' : `${chk.reason} Declaring now costs 80 points.`}
                                            </div>
                                            <div className="mt-3 flex gap-2">
                                                <button onClick={() => setModal(null)} className="flex-1 py-2.5 rounded-2xl bg-white/10 border border-white/15 font-bold">Cancel</button>
                                                <button onClick={() => (canDiscard ? doDeclare(modal.finishId) : setModal(null))}
                                                    className="flex-1 py-2.5 rounded-2xl font-extrabold text-emerald-950 bg-gradient-to-b from-emerald-300 to-emerald-500 shadow-lg">Declare</button>
                                            </div>
                                        </>
                                    );
                                })()}
                                {modal.type === 'drop' && (
                                    <>
                                        <div className="font-display font-extrabold text-xl">Drop this hand?</div>
                                        <div className="mt-2 text-[13px] text-emerald-100/85">
                                            {meSeat?.turns === 0 ? 'First drop' : 'Middle drop'}: you lose <b>{meSeat?.turns === 0 ? 20 : 40} points</b> and sit out the rest of this round.
                                        </div>
                                        <div className="mt-4 flex gap-2">
                                            <button onClick={() => setModal(null)} className="flex-1 py-2.5 rounded-2xl bg-white/10 border border-white/15 font-bold">Keep playing</button>
                                            <button onClick={() => { setModal(null); if (canDraw) send('rummyDrop'); }} className="flex-1 py-2.5 rounded-2xl font-extrabold bg-gradient-to-b from-rose-400 to-rose-600 shadow-lg">Drop</button>
                                        </div>
                                    </>
                                )}
                                {modal.type === 'leave' && (
                                    <>
                                        <div className="font-display font-extrabold text-xl">Leave the table?</div>
                                        <div className="mt-2 text-[13px] text-emerald-100/85">Leaving now counts as a drop for this round. Your friends keep playing.</div>
                                        <div className="mt-4 flex gap-2">
                                            <button onClick={() => setModal(null)} className="flex-1 py-2.5 rounded-2xl bg-white/10 border border-white/15 font-bold">Stay</button>
                                            <button onClick={() => { setModal(null); leave(false); }} className="flex-1 py-2.5 rounded-2xl font-extrabold bg-gradient-to-b from-rose-400 to-rose-600 shadow-lg">Leave</button>
                                        </div>
                                    </>
                                )}
                            </motion.div>
                        )}
                    </motion.div>
                )}
            </AnimatePresence>

            <RoundEndCard open={v.phase === 'over' && !!R} won={!!R && R.winnerId === myId}
                winner={R ? face(R.rows[R.wi]) : null}
                title={R ? (R.winnerId === myId ? 'You won! 🎉' : `${R.rows[R.wi].name} wins`) : ''}
                subtitle={R ? `${R.how === 'declare' ? 'Valid declaration' : R.how === 'last' ? 'Everyone else is out' : 'Deck limit — lowest points wins'} · Round ${R.round}` : ''}
                delta={myRow ? myRow.chips : 0} xp={R && R.winnerId === myId ? 60 : 20} trophies={0} levelUp={0}
                extras={myRow?.bounty ? ['Bounty +30'] : []}
                onHome={() => leave(true)} onLobby={() => leave(false)}
                onNext={() => (isHost ? send('rummyNext') : showToast(`Waiting for ${nameOf(v, v.hostId)} to start the next round`))}
                nextOk={isHost} nextLabel={isHost ? 'Next round' : 'Waiting for host…'}>
                {R && R.rows.map((r, i) => (
                    <div key={r.id} className={`flex items-center gap-2.5 px-2.5 py-1.5 border-b border-white/5 last:border-0 ${i === R.wi ? 'bg-amber-300/10' : ''}`}>
                        <Avatar p={face(r)} size={28} />
                        <div className="w-[78px] shrink-0 min-w-0">
                            <div className="text-[12px] font-bold truncate">{r.id === myId ? 'You' : r.name}{r.bounty ? ' ⭐' : ''}</div>
                            <div className={`text-[10px] font-semibold ${r.status === 'winner' ? 'text-amber-300' : r.status === 'lost' ? 'text-emerald-100/60' : 'text-rose-300'}`}>
                                {r.status === 'winner' ? 'Winner' : r.status === 'dropped' ? (r.pts === 20 ? 'First drop' : 'Middle drop') : r.status === 'wrong' ? 'Wrong show' : r.status === 'left' ? 'Left' : 'Lost'}
                            </div>
                        </div>
                        <div className="flex-1 min-w-0"><MiniGroups groups={r.groups} wr={R.wr} w={20} label={labelOf} isBounty={isBounty} /></div>
                        <div className="text-right shrink-0 w-[64px]">
                            <div className="text-[13px] font-black">{r.pts} pts</div>
                            <div className={`text-[11px] font-black ${r.chips >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>{r.chips >= 0 ? '+' : ''}{r.chips} · Σ{r.total}</div>
                        </div>
                    </div>
                ))}
            </RoundEndCard>
        </div>
    );
}
