// Rummy engine (13-card Indian points rummy) for the server.
// CommonJS port of frontend/src/pages/rummy/engine.js — keep the two in sync.

const SUITS = ['S', 'H', 'C', 'D'];
const isRed = (s) => s === 'H' || s === 'D';
const rankLabel = (r) => (r === 1 ? 'A' : r === 11 ? 'J' : r === 12 ? 'Q' : r === 13 ? 'K' : String(r));
const SUIT_NAME = { S: 'Spades', H: 'Hearts', C: 'Clubs', D: 'Diamonds' };

let uid = 0;

function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

// 2 standard decks + 2 printed jokers = 106 cards
function buildDeck() {
    const cards = [];
    for (let d = 0; d < 2; d++) for (const s of SUITS) for (let r = 1; r <= 13; r++) cards.push({ id: `k${++uid}`, r, s });
    cards.push({ id: `k${++uid}`, r: 0, s: 'X', joker: true });
    cards.push({ id: `k${++uid}`, r: 0, s: 'X', joker: true });
    return shuffle(cards);
}

const isJoker = (c, wr) => !!c.joker || c.r === wr;
const cardPoints = (c, wr) => (isJoker(c, wr) ? 0 : c.r === 1 || c.r >= 11 ? 10 : c.r);
const handPoints = (cards, wr) => cards.reduce((t, c) => t + cardPoints(c, wr), 0);

function consecutive(ranks) {
    for (const hi of [false, true]) {
        const v = ranks.map((r) => (hi && r === 1 ? 14 : r)).sort((a, b) => a - b);
        let ok = true;
        for (let i = 1; i < v.length; i++) if (v[i] !== v[i - 1] + 1) { ok = false; break; }
        if (ok) return true;
    }
    return false;
}

// 'pure' | 'seq' | 'set' | 'invalid'
function classify(cards, wr) {
    if (!cards || cards.length < 3) return 'invalid';
    const s0 = cards[0].s;
    // pure: no printed joker; wild cards allowed only in their natural place
    if (!cards.some((c) => c.joker) && cards.every((c) => c.s === s0) && consecutive(cards.map((c) => c.r))) return 'pure';
    const jk = cards.filter((c) => isJoker(c, wr)).length;
    const nat = cards.filter((c) => !isJoker(c, wr));
    if (!nat.length) return 'seq';
    if (cards.length <= 13 && nat.every((c) => c.s === nat[0].s)) {
        const rs = nat.map((c) => c.r);
        if (new Set(rs).size === rs.length) {
            for (const hi of [false, true]) {
                const v = rs.map((r) => (hi && r === 1 ? 14 : r));
                const span = Math.max(...v) - Math.min(...v) + 1;
                if (span - v.length <= jk) return 'seq';
            }
        }
    }
    if (cards.length <= 4 && nat.every((c) => c.r === nat[0].r) && new Set(nat.map((c) => c.s)).size === nat.length) return 'set';
    return 'invalid';
}

function checkDeclaration(groups, wr) {
    const kinds = groups.map((g) => classify(g, wr));
    const pure = kinds.filter((k) => k === 'pure').length;
    const seqs = pure + kinds.filter((k) => k === 'seq').length;
    const bad = kinds.filter((k) => k === 'invalid').length;
    let reason = '';
    if (!pure) reason = 'You need at least one pure sequence (no jokers).';
    else if (seqs < 2) reason = 'You need at least two sequences.';
    else if (bad) reason = `${bad} group${bad > 1 ? 's are' : ' is'} not a valid set or sequence.`;
    return { valid: !reason, kinds, pure, seqs, reason };
}

// deadwood of a hand as the player arranged it
function groupsDeadwood(groups, wr) {
    const { kinds, pure, seqs } = checkDeclaration(groups, wr);
    let pts = 0;
    groups.forEach((g, i) => {
        const k = kinds[i];
        if (pure && seqs >= 2) { if (k === 'invalid') pts += handPoints(g, wr); }
        else if (pure) { if (k !== 'pure') pts += handPoints(g, wr); }
        else pts += handPoints(g, wr);
    });
    return Math.min(80, pts);
}

// order a group nicely for display (jokers placed into sequence gaps)
function orderGroup(cards, wr) {
    const kind = classify(cards, wr);
    if (kind === 'pure') {
        for (const hi of [false, true]) {
            const v = cards.map((c) => ({ c, r: hi && c.r === 1 ? 14 : c.r })).sort((a, b) => a.r - b.r);
            if (v.every((x, i) => !i || x.r === v[i - 1].r + 1)) return v.map((x) => x.c);
        }
    }
    const jk = cards.filter((c) => isJoker(c, wr));
    const nat = cards.filter((c) => !isJoker(c, wr));
    if (kind === 'seq' && nat.length) {
        for (const hi of [false, true]) {
            const v = nat.map((c) => ({ c, r: hi && c.r === 1 ? 14 : c.r })).sort((a, b) => a.r - b.r);
            const span = v[v.length - 1].r - v[0].r + 1;
            if (span - v.length > jk.length) continue;
            const out = [];
            const j = jk.slice();
            v.forEach((x, i) => {
                if (i) for (let g = v[i - 1].r + 1; g < x.r; g++) out.push(j.shift());
                out.push(x.c);
            });
            return [...out, ...j];
        }
    }
    return [...nat.sort((a, b) => SUITS.indexOf(a.s) - SUITS.indexOf(b.s) || a.r - b.r), ...jk];
}

// sort a hand into suit groups (jokers last) → arrays of ids
function sortGroups(hand, wr) {
    const groups = [];
    for (const s of SUITS) {
        const g = hand.filter((c) => !isJoker(c, wr) && c.s === s).sort((a, b) => a.r - b.r);
        if (g.length) groups.push(g.map((c) => c.id));
    }
    const jk = hand.filter((c) => isJoker(c, wr));
    if (jk.length) groups.push(jk.map((c) => c.id));
    return groups;
}

// ── arrangement search ───────────────────────────────────────────
function genCandidates(hand, wr) {
    const J = hand.filter((c) => isJoker(c, wr)).length;
    const has = new Set(hand.filter((c) => !c.joker).map((c) => c.s + c.r));
    const out = [];
    for (const s of SUITS) {
        for (let lo = 1; lo <= 13; lo++) {
            if (!has.has(s + lo)) continue;
            const needs = [{ s, r: lo }];
            let missing = 0;
            for (let hi = lo; hi <= 14 && hi - lo < 13; hi++) {
                if (hi > lo) {
                    const rr = hi === 14 ? 1 : hi;
                    if (has.has(s + rr)) needs.push({ s, r: rr });
                    else { missing++; if (missing > J) break; continue; }
                }
                const len = hi - lo + 1;
                const need = missing + Math.max(0, 3 - len);
                if (need <= J) out.push({ type: need ? 'seq' : 'pure', needs: needs.slice(), jokers: need });
            }
        }
    }
    for (let r = 1; r <= 13; r++) {
        const ss = SUITS.filter((s) => has.has(s + r));
        for (let mask = 1; mask < 1 << ss.length; mask++) {
            const sub = ss.filter((_, i) => mask & (1 << i));
            if (sub.length >= 3) out.push({ type: 'set', needs: sub.map((s) => ({ s, r })), jokers: 0 });
            else if (sub.length === 2 && J >= 1) out.push({ type: 'set', needs: sub.map((s) => ({ s, r })), jokers: 1 });
        }
    }
    return out;
}

function resolve(cand, forced, used, hand, wr) {
    const picked = [forced];
    const ids = new Set([forced.id]);
    let forcedDone = false;
    for (const n of cand.needs) {
        if (!forcedDone && n.s === forced.s && n.r === forced.r) { forcedDone = true; continue; }
        let found = null;
        for (const c of hand) {
            if (c.joker || c.s !== n.s || c.r !== n.r || used.has(c.id) || ids.has(c.id)) continue;
            if (!found || (isJoker(found, wr) && !isJoker(c, wr))) found = c;
        }
        if (!found) return null;
        picked.push(found);
        ids.add(found.id);
    }
    if (cand.jokers) {
        const pool = hand.filter((c) => isJoker(c, wr) && !used.has(c.id) && !ids.has(c.id))
            .sort((a, b) => (b.joker ? 1 : 0) - (a.joker ? 1 : 0));
        if (pool.length < cand.jokers) return null;
        for (let i = 0; i < cand.jokers; i++) picked.push(pool[i]);
    }
    return picked;
}

function meldCounts(melds) {
    let pure = 0, seq = 0;
    for (const m of melds) { if (m.type === 'pure') pure++; else if (m.type === 'seq') seq++; }
    return { pure, seqs: pure + seq };
}

function strictScore(melds, hand, used, wr) {
    const { pure, seqs } = meldCounts(melds);
    let pts;
    if (pure && seqs >= 2) pts = handPoints(hand.filter((c) => !used.has(c.id)), wr);
    else if (pure) {
        const pureIds = new Set(melds.filter((m) => m.type === 'pure').flatMap((m) => m.cards.map((c) => c.id)));
        pts = handPoints(hand.filter((c) => !pureIds.has(c.id)), wr);
    } else pts = handPoints(hand, wr);
    return Math.min(80, pts);
}

const near = (a, b) => (a.s === b.s && a.r !== b.r && (Math.abs(a.r - b.r) <= 2 || (a.r === 1 && b.r >= 12) || (b.r === 1 && a.r >= 12)))
    || (a.r === b.r && a.s !== b.s);

// heuristic hand quality for the AI (lower = better; <= 0 means ready to declare)
function heurScore(melds, hand, used, wr) {
    const { pure, seqs } = meldCounts(melds);
    const loose = hand.filter((c) => !used.has(c.id));
    const nat = loose.filter((c) => !isJoker(c, wr));
    const freeJ = loose.length - nat.length;
    let s = 0;
    for (const c of nat) {
        const p = cardPoints(c, wr);
        s += nat.some((o) => o !== c && near(o, c)) ? p * 0.45 + 1.5 : p + 3;
    }
    s -= Math.min(freeJ, nat.length) * 2;
    if (!pure) s += 28;
    if (seqs < 2) s += 12;
    return s;
}

function bestArrangement(hand, wr, mode = 'strict', limit = 5000) {
    const cands = genCandidates(hand, wr);
    const byKey = {};
    for (const c of cands) for (const n of c.needs) (byKey[n.s + n.r] ||= []).push(c);
    Object.values(byKey).forEach((arr) => arr.sort((a, b) => (b.needs.length - a.needs.length) || (a.jokers - b.jokers)));
    const nat = hand.filter((c) => !isJoker(c, wr)).sort((a, b) => cardPoints(b, wr) - cardPoints(a, wr));
    const used = new Set();
    const melds = [];
    const score = mode === 'strict' ? strictScore : heurScore;
    let best = null, bestScore = Infinity, nodes = 0;
    const dfs = (i) => {
        if (nodes++ > limit) return;
        while (i < nat.length && used.has(nat[i].id)) i++;
        if (i >= nat.length) {
            const s = score(melds, hand, used, wr);
            if (s < bestScore) { bestScore = s; best = melds.map((m) => ({ type: m.type, cards: m.cards.slice() })); }
            if (mode === 'strict' && bestScore === 0) nodes = limit + 1;
            return;
        }
        const c = nat[i];
        for (const cand of byKey[c.s + c.r] || []) {
            const cards = resolve(cand, c, used, hand, wr);
            if (!cards) continue;
            cards.forEach((x) => used.add(x.id));
            melds.push({ type: cand.type, cards });
            dfs(i + 1);
            melds.pop();
            cards.forEach((x) => used.delete(x.id));
            if (nodes > limit) return;
        }
        dfs(i + 1);
    };
    dfs(0);
    if (!best) { best = []; bestScore = score([], hand, new Set(), wr); }
    const usedIds = new Set(best.flatMap((m) => m.cards.map((c) => c.id)));
    return { melds: best, loose: hand.filter((c) => !usedIds.has(c.id)), score: bestScore };
}

// place leftover jokers into melds without breaking the declaration
function attachLoose(melds, loose, wr) {
    const groups = melds.map((m) => m.cards.slice());
    const extra = [];
    const pri = { seq: 0, set: 1, pure: 2, invalid: 3 };
    for (const j of loose) {
        if (!isJoker(j, wr)) { extra.push(j); continue; }
        const order = groups.map((_, i) => i).sort((a, b) => pri[classify(groups[a], wr)] - pri[classify(groups[b], wr)]);
        let placed = false;
        for (const i of order) {
            const trial = groups.map((g, k) => (k === i ? [...g, j] : g));
            const chk = checkDeclaration(trial, wr);
            if (classify(trial[i], wr) !== 'invalid' && chk.pure >= 1 && chk.seqs >= 2) { groups[i].push(j); placed = true; break; }
        }
        if (!placed) extra.push(j);
    }
    if (extra.length) groups.push(extra);
    return groups.map((g) => orderGroup(g, wr));
}

// best strict deadwood for end-of-round scoring, with display groups
function deadwoodInfo(hand, wr) {
    const r = bestArrangement(hand, wr, 'strict', 9000);
    const groups = r.melds.map((m) => orderGroup(m.cards, wr));
    if (r.loose.length) groups.push(r.loose);
    return { pts: r.score, groups };
}

// ── computer player ─────────────────────────────────────────────
const HEUR_LIMIT = 2200;
// the draw choice and the discard choice evaluate the same hands → memoise (bounded)
const evalMemo = new Map();
const evalHand = (hand, wr) => {
    const key = wr + ':' + hand.map((c) => (c.joker ? 'X' : c.s + c.r)).sort().join(',');
    let v = evalMemo.get(key);
    if (v === undefined) {
        v = bestArrangement(hand, wr, 'heur', HEUR_LIMIT).score;
        if (evalMemo.size > 1500) evalMemo.clear();
        evalMemo.set(key, v);
    }
    return v;
};

// ids of the cards that are NOT deadwood in an arranged hand (mirrors groupsDeadwood)
function meldedIds(groups, wr) {
    const { kinds, pure, seqs } = checkDeclaration(groups, wr);
    const ids = new Set();
    groups.forEach((g, i) => {
        const k = kinds[i];
        const counts = pure && seqs >= 2 ? k !== 'invalid' : pure ? k === 'pure' : false;
        if (counts) g.forEach((c) => ids.add(c.id));
    });
    return ids;
}

// smart arrangement for the "Sort" button: melds first, then the rest by suit
function smartSortGroups(hand, wr) {
    const r = bestArrangement(hand, wr, 'strict', 6000);
    const groups = r.melds.map((m) => orderGroup(m.cards, wr).map((c) => c.id));
    const used = new Set(groups.flat());
    for (const s of SUITS) {
        const g = hand.filter((c) => !used.has(c.id) && !isJoker(c, wr) && c.s === s).sort((a, b) => a.r - b.r);
        if (g.length) groups.push(g.map((c) => c.id));
    }
    const jk = hand.filter((c) => !used.has(c.id) && isJoker(c, wr));
    if (jk.length) groups.push(jk.map((c) => c.id));
    return groups;
}

function discardOptions(hand, wr, excludeId) {
    const memo = new Map();
    const out = [];
    for (const c of hand) {
        if (c.id === excludeId) continue;
        const key = c.joker ? 'X' : c.s + c.r;
        let sc = memo.get(key);
        if (sc === undefined) { sc = evalHand(hand.filter((x) => x !== c), wr); memo.set(key, sc); }
        out.push({ card: c, score: sc, adj: sc - cardPoints(c, wr) * 0.02 });
    }
    return out.sort((a, b) => a.adj - b.adj);
}

function findDeclare(hand, wr, opts) {
    for (const o of opts) {
        if (o.score > 0.001) continue;
        const rest = hand.filter((x) => x !== o.card);
        const r = bestArrangement(rest, wr, 'strict', 9000);
        if (r.score !== 0) continue;
        const groups = attachLoose(r.melds, r.loose, wr);
        if (groups.flat().length === rest.length && checkDeclaration(groups, wr).valid) return { finishId: o.card.id, groups };
    }
    return null;
}

function botDrawChoice(hand, wr, top, turns, skill = 0.9) {
    if (turns === 0) {
        const jokers = hand.filter((c) => isJoker(c, wr)).length;
        const r = bestArrangement(hand, wr, 'heur', HEUR_LIMIT);
        const hasPure = r.melds.some((m) => m.type === 'pure');
        if (!jokers && !hasPure && r.score > 110 && Math.random() < 0.3) return 'drop';
    } else if (turns > 22 && Math.random() < 0.04) {
        if (evalHand(hand, wr) > 70) return 'drop';
    }
    if (!top || isJoker(top, wr)) return 'closed';
    const cur = evalHand(hand, wr);
    const opts = discardOptions([...hand, top], wr, top.id);
    const best = opts[0] ? opts[0].score : Infinity;
    if (best <= 0 && Math.random() < skill + 0.15) return 'open';
    if (best < cur - 1.5 && Math.random() < skill + 0.08) return 'open';
    return 'closed';
}

function botAfterDraw(hand, wr, drawnOpenId, skill = 0.9) {
    const opts = discardOptions(hand, wr, drawnOpenId);
    const dec = findDeclare(hand, wr, opts);
    if (dec) return { declare: dec };
    let pick = opts[0];
    if (Math.random() > skill) {
        const pool = opts.slice(0, 3).filter((o) => !isJoker(o.card, wr));
        if (pool.length) pick = pool[Math.floor(Math.random() * pool.length)];
    }
    return { discard: pick.card.id };
}

module.exports = { SUITS, isRed, rankLabel, SUIT_NAME, shuffle, buildDeck, isJoker, cardPoints, handPoints, classify, checkDeclaration, groupsDeadwood, orderGroup, sortGroups, bestArrangement, attachLoose, deadwoodInfo, evalHand, meldedIds, smartSortGroups, discardOptions, findDeclare, botDrawChoice, botAfterDraw };
