// Meld Rummy engine (lay-down rummy): lay sets / sequences on the table during your
// turn, add to any table meld once you have laid one, swap table jokers, and win by
// playing out every card with the last one going to the discard pile.
import { SUITS, shuffle } from './engine.js';

let uid = 0;
let mid = 0;

// 2 decks, 2 jokers per deck → 108 cards
export function buildMeldDeck() {
    const cards = [];
    for (let d = 0; d < 2; d++) {
        for (const s of SUITS) for (let r = 1; r <= 13; r++) cards.push({ id: `m${++uid}`, r, s });
        cards.push({ id: `m${++uid}`, r: 0, s: 'X', joker: true }, { id: `m${++uid}`, r: 0, s: 'X', joker: true });
    }
    return shuffle(cards);
}

export const cardValue = (c) => (c.joker ? 20 : c.r === 1 ? 11 : c.r >= 11 ? 10 : c.r);
export const handValue = (cards) => cards.reduce((t, c) => t + cardValue(c), 0);
const bySuit = (a, b) => SUITS.indexOf(a.s) - SUITS.indexOf(b.s);

// → null | { kind: 'set'|'seq', ordered, jokerAs: { [jokerId]: { r, s } }, r?, s?, lo?, hi? }
export function analyzeMeld(cards) {
    if (!cards || cards.length < 3) return null;
    const jk = cards.filter((c) => c.joker);
    const nat = cards.filter((c) => !c.joker);
    if (nat.length < 2) return null;
    if (cards.length <= 4 && nat.every((c) => c.r === nat[0].r) && new Set(nat.map((c) => c.s)).size === nat.length) {
        const missing = SUITS.filter((s) => !nat.some((c) => c.s === s));
        const jokerAs = {};
        jk.forEach((j, i) => { jokerAs[j.id] = { r: nat[0].r, s: missing[i] }; });
        return { kind: 'set', r: nat[0].r, ordered: [...nat.slice().sort(bySuit), ...jk], jokerAs };
    }
    if (!nat.every((c) => c.s === nat[0].s)) return null;
    const s = nat[0].s;
    for (const hiAce of [false, true]) {
        const v = nat.map((c) => ({ c, r: hiAce && c.r === 1 ? 14 : c.r })).sort((a, b) => a.r - b.r);
        if (v.some((x, i) => i && x.r === v[i - 1].r)) return null;
        const maxHi = v[0].r === 1 ? 13 : 14;
        const minLo = v[v.length - 1].r === 14 ? 2 : 1;
        let lo = v[0].r, hi = v[v.length - 1].r;
        const gaps = hi - lo + 1 - v.length;
        if (gaps > jk.length) continue;
        let extra = jk.length - gaps;
        const js = jk.slice();
        const out = [];
        const jokerAs = {};
        v.forEach((x, i) => {
            if (i) for (let r = v[i - 1].r + 1; r < x.r; r++) { const j = js.shift(); jokerAs[j.id] = { r, s }; out.push(j); }
            out.push(x.c);
        });
        while (extra > 0 && hi < maxHi && hi - lo + 1 < 13) { hi++; const j = js.shift(); jokerAs[j.id] = { r: hi, s }; out.push(j); extra--; }
        while (extra > 0 && lo > minLo && hi - lo + 1 < 13) { lo--; const j = js.shift(); jokerAs[j.id] = { r: lo, s }; out.unshift(j); extra--; }
        if (extra > 0) continue;
        return { kind: 'seq', s, lo, hi, ordered: out, jokerAs };
    }
    return null;
}

export function makeMeld(cards, owner, id) {
    const info = analyzeMeld(cards);
    return info ? { id: id || `md${++mid}`, owner, cards: info.ordered, info } : null;
}
export function meldWith(meld, add) {
    const info = analyzeMeld([...meld.cards, ...add]);
    return info ? { ...meld, cards: info.ordered, info } : null;
}
// joker in `meld` that natural `card` can replace, or null
export function swapTarget(meld, card) {
    if (!card || card.joker) return null;
    for (const c of meld.cards) {
        if (!c.joker) continue;
        const as = meld.info.jokerAs[c.id];
        if (!as) continue;
        let ok = false;
        if (meld.info.kind === 'seq') ok = as.s === card.s && (as.r === card.r || (as.r === 14 && card.r === 1));
        else ok = card.r === meld.info.r && !meld.cards.some((x) => !x.joker && x.s === card.s);
        if (ok && analyzeMeld(meld.cards.map((x) => (x === c ? card : x)))) return c;
    }
    return null;
}
export function meldAfterSwap(meld, joker, card) {
    const info = analyzeMeld(meld.cards.map((x) => (x.id === joker.id ? card : x)));
    return info ? { ...meld, cards: info.ordered, info } : null;
}
export const meldLabel = (m) => (m && m.kind === 'set' ? 'Set' : 'Sequence');

// ── finding melds in a hand ───────────────────────────────────
function candidates(hand) {
    const J = hand.filter((c) => c.joker).length;
    const has = new Set(hand.filter((c) => !c.joker).map((c) => c.s + c.r));
    const out = [];
    for (const s of SUITS) {
        for (let lo = 1; lo <= 13; lo++) {
            if (!has.has(s + lo)) continue;
            const needs = [{ s, r: lo }];
            let missing = 0;
            for (let hi = lo + 1; hi <= 14 && hi - lo < 13; hi++) {
                const rr = hi === 14 ? 1 : hi;
                if (!has.has(s + rr)) { missing++; if (missing > J) break; continue; }
                needs.push({ s, r: rr });
                const len = hi - lo + 1;
                const need = missing + Math.max(0, 3 - len);
                if (need <= J) out.push({ needs: needs.slice(), jokers: need });
            }
        }
    }
    for (let r = 1; r <= 13; r++) {
        const ss = SUITS.filter((s) => has.has(s + r));
        for (let mask = 1; mask < 1 << ss.length; mask++) {
            const sub = ss.filter((_, i) => mask & (1 << i));
            if (sub.length >= 3) out.push({ needs: sub.map((s) => ({ s, r })), jokers: 0 });
            else if (sub.length === 2 && J >= 1) out.push({ needs: sub.map((s) => ({ s, r })), jokers: 1 });
        }
    }
    return out;
}

// best melds to lay from `hand` (minimise value left), keeping at least `keep` cards
export function findMelds(hand, keep = 1, limit = 4000) {
    const cands = candidates(hand);
    const byKey = {};
    for (const c of cands) for (const n of c.needs) (byKey[n.s + n.r] ||= []).push(c);
    Object.values(byKey).forEach((a) => a.sort((x, y) => (y.needs.length - x.needs.length) || (x.jokers - y.jokers)));
    const nat = hand.filter((c) => !c.joker).sort((a, b) => cardValue(b) - cardValue(a));
    const used = new Set();
    const melds = [];
    let best = [], bestScore = handValue(hand), nodes = 0;
    const resolve = (cand, forced) => {
        const picked = [forced];
        const ids = new Set([forced.id]);
        let done = false;
        for (const n of cand.needs) {
            if (!done && n.s === forced.s && n.r === forced.r) { done = true; continue; }
            const f = hand.find((c) => !c.joker && c.s === n.s && c.r === n.r && !used.has(c.id) && !ids.has(c.id));
            if (!f) return null;
            picked.push(f);
            ids.add(f.id);
        }
        if (cand.jokers) {
            const pool = hand.filter((c) => c.joker && !used.has(c.id));
            if (pool.length < cand.jokers) return null;
            picked.push(...pool.slice(0, cand.jokers));
        }
        return analyzeMeld(picked) ? picked : null;
    };
    const dfs = (i) => {
        if (nodes++ > limit) return;
        while (i < nat.length && used.has(nat[i].id)) i++;
        if (i >= nat.length) {
            const left = hand.filter((c) => !used.has(c.id));
            if (left.length < keep) return;
            const sc = handValue(left);
            if (sc < bestScore) { bestScore = sc; best = melds.map((m) => m.slice()); }
            return;
        }
        const c = nat[i];
        for (const cand of byKey[c.s + c.r] || []) {
            const cards = resolve(cand, c);
            if (!cards) continue;
            cards.forEach((x) => used.add(x.id));
            melds.push(cards);
            dfs(i + 1);
            melds.pop();
            cards.forEach((x) => used.delete(x.id));
        }
        dfs(i + 1);
    };
    dfs(0);
    return best;
}

// arrange a hand: melds first, then the rest by suit → arrays of card ids
export function smartGroups(hand) {
    const melds = findMelds(hand, 0);
    const used = new Set(melds.flat().map((c) => c.id));
    const groups = melds.map((m) => analyzeMeld(m).ordered.map((c) => c.id));
    for (const s of SUITS) {
        const g = hand.filter((c) => !used.has(c.id) && !c.joker && c.s === s).sort((a, b) => a.r - b.r);
        if (g.length) groups.push(g.map((c) => c.id));
    }
    const jk = hand.filter((c) => !used.has(c.id) && c.joker);
    if (jk.length) groups.push(jk.map((c) => c.id));
    return groups;
}

const near = (a, b) => !a.joker && !b.joker && a.id !== b.id && (
    (a.s === b.s && a.r !== b.r && (Math.abs(a.r - b.r) <= 2 || (a.r === 1 && b.r >= 12) || (b.r === 1 && a.r >= 12)))
    || (a.r === b.r && a.s !== b.s));

export function pickDiscard(hand, excludeId, melds = []) {
    if (hand.length === 1) return hand[0];
    let best = null, bs = -Infinity;
    for (const c of hand) {
        if (c.id === excludeId) continue;
        let sc = c.joker ? -100 : cardValue(c) - hand.filter((o) => near(o, c)).length * 7;
        if (!c.joker && melds.some((m) => meldWith(m, [c]))) sc -= 4; // keep cards that fit table melds
        sc += Math.random() * 1.5;
        if (sc > bs) { bs = sc; best = c; }
    }
    return best || hand.find((c) => c.id !== excludeId) || hand[0];
}

export function botWantsOpen(hand, top, hasLaid, melds, skill = 0.85) {
    if (!top || Math.random() > skill + 0.1) return false;
    const with_ = findMelds([...hand, top], 1);
    if (with_.some((m) => m.includes(top))) {
        const gain = handValue(hand.filter((c) => !findMelds(hand, 1).flat().includes(c)));
        const after = handValue([...hand, top].filter((c) => !with_.flat().includes(c)));
        if (after <= gain) return true;
    }
    return hasLaid && !top.joker && melds.some((m) => meldWith(m, [top]));
}

// plan a whole bot turn after drawing → { actions, discardId }
// actions: {type:'lay', meldId, ids} | {type:'add', meldId, ids} | {type:'swap', meldId, cardId, jokerId}
export function planBotTurn(hand, hasLaid, tableMelds, owner, drawnOpenId) {
    let h = hand.slice();
    let laid = hasLaid;
    let ms = tableMelds.map((m) => ({ ...m }));
    const actions = [];
    const remove = (ids) => { h = h.filter((c) => !ids.includes(c.id)); };

    const layAll = () => {
        for (const cards of findMelds(h, 1)) {
            if (h.length - cards.length < 1) break;
            const m = makeMeld(cards, owner);
            if (!m) continue;
            ms.push(m);
            const ids = cards.map((c) => c.id);
            actions.push({ type: 'lay', meldId: m.id, ids });
            remove(ids);
            laid = true;
        }
    };
    layAll();
    if (laid) {
        // joker swaps that we can use straight away
        let swapped = true;
        for (let guard = 0; swapped && guard < 4; guard++) {
            swapped = false;
            for (const c of h.filter((x) => !x.joker)) {
                if (h.length < 2) break;
                const mi = ms.findIndex((m) => swapTarget(m, c));
                if (mi < 0) continue;
                const j = swapTarget(ms[mi], c);
                const m2 = meldAfterSwap(ms[mi], j, c);
                if (!m2) continue;
                const h2 = [...h.filter((x) => x.id !== c.id), j];
                const ms2 = ms.map((m, k) => (k === mi ? m2 : m));
                const lay = findMelds(h2, 1).find((m) => m.includes(j));
                if (lay && h2.length - lay.length >= 1) {
                    const nm = makeMeld(lay, owner);
                    actions.push({ type: 'swap', meldId: m2.id, cardId: c.id, jokerId: j.id });
                    actions.push({ type: 'lay', meldId: nm.id, ids: lay.map((x) => x.id) });
                    ms = [...ms2, nm];
                    h = h2.filter((x) => !lay.includes(x));
                    swapped = true;
                    break;
                }
                const ai = ms2.findIndex((m, k) => k !== mi && meldWith(m, [j]));
                if (ai >= 0 && h2.length > 1) {
                    actions.push({ type: 'swap', meldId: m2.id, cardId: c.id, jokerId: j.id });
                    actions.push({ type: 'add', meldId: ms2[ai].id, ids: [j.id] });
                    ms = ms2.map((m, k) => (k === ai ? meldWith(m, [j]) : m));
                    h = h2.filter((x) => x.id !== j.id);
                    swapped = true;
                    break;
                }
            }
        }
        // add single cards to table melds
        let changed = true;
        while (changed && h.length > 1) {
            changed = false;
            const order = h.slice().sort((a, b) => cardValue(b) - cardValue(a));
            for (const c of order) {
                if (h.length <= 1) break;
                if (c.joker && h.length > 3) continue;
                const mi = ms.findIndex((m) => meldWith(m, [c]));
                if (mi < 0) continue;
                ms[mi] = meldWith(ms[mi], [c]);
                actions.push({ type: 'add', meldId: ms[mi].id, ids: [c.id] });
                remove([c.id]);
                changed = true;
                break;
            }
        }
    }
    const dc = pickDiscard(h, h.length > 1 ? drawnOpenId : null, ms);
    return { actions, discardId: dc.id };
}
