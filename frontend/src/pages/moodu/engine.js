// Moodu Mukkalu (pool game) rules engine. Pure functions, no React, testable in Node.
// Play chips only: nothing here touches real money.
//
// Rules
//  - Everyone puts the boot into the pool. When the pool is empty, everyone puts the boot in again.
//  - On your turn you get two open cards (A = 1 ... K = 13).
//  - You bet any amount from the boot up to the whole pool (and never more than your chips), or pass.
//  - A third card is turned. Strictly between your two cards: you win your bet from the pool.
//    Outside them: your bet goes into the pool. Equal to one of them ("post"): you pay double.
//  - If your two cards are equal or next to each other (nothing can fall between) you get a fresh pair.
//  - A round ends when the pool is empty, or after MAX_LAPS laps (the pool is then shared back).

export const SUITS = ['S', 'H', 'C', 'D'];
export const MAX_LAPS = 4;

export function buildDeck() {
    const d = [];
    for (const s of SUITS) for (let r = 1; r <= 13; r++) d.push({ id: `${s}${r}`, r, s });
    return d;
}

export function shuffle(arr, rnd = Math.random) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

export const lowHigh = (pair) => {
    const [a, b] = pair;
    return a.r <= b.r ? [a.r, b.r] : [b.r, a.r];
};
/** Number of ranks strictly between the two cards (0 = nothing can fall between). */
export const gap = (pair) => {
    const [lo, hi] = lowHigh(pair);
    return Math.max(0, hi - lo - 1);
};

/** Outcome of the third card against the pair: 'between' | 'outside' | 'post'. */
export function judge(pair, third) {
    const [lo, hi] = lowHigh(pair);
    if (third.r === lo || third.r === hi) return 'post';
    return third.r > lo && third.r < hi ? 'between' : 'outside';
}

/** Chance of each outcome given the cards still in the deck. */
export function odds(pair, deck) {
    const [lo, hi] = lowHigh(pair);
    let between = 0, post = 0;
    for (const c of deck) {
        if (c.r === lo || c.r === hi) post++;
        else if (c.r > lo && c.r < hi) between++;
    }
    const n = Math.max(1, deck.length);
    return { between: between / n, post: post / n, outside: (n - between - post) / n };
}

function draw(st, n, rnd) {
    let deck = st.deck;
    if (deck.length < n + 1) deck = shuffle(buildDeck(), rnd);
    return { cards: deck.slice(0, n), deck: deck.slice(n) };
}

/** Deal a fresh pair to the current player, redealing while no card can fall between. */
function dealPair(st, rnd) {
    let s = st;
    let tries = 0;
    for (;;) {
        const d = draw(s, 2, rnd);
        s = { ...s, deck: d.deck };
        if (gap(d.cards) > 0 || tries++ > 20) return { ...s, pair: d.cards, third: null, outcome: null, bet: 0 };
    }
}

const sumChips = (players) => players.reduce((t, p) => t + p.chips, 0);

/** Put the boot in from everyone (those with chips). */
function ante(st) {
    let pool = st.pool;
    const players = st.players.map((p) => {
        const pay = Math.min(st.boot, p.chips);
        pool += pay;
        return { ...p, chips: p.chips - pay, net: p.net - pay };
    });
    return { ...st, players, pool };
}

/**
 * Start a round. seats: [{ id, name, avatar, bot, chips }].
 */
export function newRound(seats, { boot = 10, starter = 0, rnd = Math.random } = {}) {
    let st = {
        players: seats.map((s) => ({ ...s, net: 0 })),
        boot,
        pool: 0,
        deck: shuffle(buildDeck(), rnd),
        turn: starter,
        starter,
        turnsTaken: 0,
        phase: 'bet', // bet | reveal | over
        pair: null,
        third: null,
        outcome: null,
        bet: 0,
        history: [],
        result: null,
    };
    st = ante(st);
    st.total = sumChips(st.players) + st.pool;
    return dealPair(st, rnd);
}

export const minBet = (st) => Math.min(st.boot, st.pool, st.players[st.turn].chips);
/** The most the current player may bet: the pool, and no more than half their chips (a post costs double). */
export const maxBet = (st) => Math.max(0, Math.min(st.pool, Math.floor(st.players[st.turn].chips / 2)));
export const canBet = (st) => st.phase === 'bet' && maxBet(st) >= Math.max(1, minBet(st));

/** Place a bet (amount clamped to the legal range) or pass (amount 0). Turns the third card. */
export function play(st, amount, { rnd = Math.random } = {}) {
    if (st.phase !== 'bet') return st;
    const i = st.turn;
    const bet = amount > 0 && canBet(st) ? Math.max(minBet(st), Math.min(maxBet(st), Math.floor(amount))) : 0;
    const d = draw(st, 1, rnd);
    const third = d.cards[0];
    const outcome = bet ? judge(st.pair, third) : 'pass';
    let pool = st.pool;
    const players = st.players.map((p) => ({ ...p }));
    let delta = 0;
    if (outcome === 'between') delta = bet;
    else if (outcome === 'outside') delta = -bet;
    else if (outcome === 'post') delta = -Math.min(players[i].chips, bet * 2);
    players[i].chips += delta;
    players[i].net += delta;
    pool -= delta;
    const entry = { i, pair: st.pair, third, bet, outcome, delta };
    return { ...st, deck: d.deck, players, pool, third, outcome, bet, phase: 'reveal', history: [...st.history, entry] };
}

/** After the reveal: next player's turn, a new ante, or the end of the round. */
export function next(st, { rnd = Math.random } = {}) {
    if (st.phase !== 'reveal') return st;
    const turnsTaken = st.turnsTaken + 1;
    const n = st.players.length;
    let s = { ...st, turnsTaken };
    if (s.pool <= 0) return endRound({ ...s, pool: 0 }, 'pool won');
    if (turnsTaken >= n * MAX_LAPS) {
        // share what is left back to everyone so the round can close
        const share = Math.floor(s.pool / n);
        let rest = s.pool - share * n;
        const players = s.players.map((p) => {
            const extra = rest-- > 0 ? 1 : 0;
            return { ...p, chips: p.chips + share + extra, net: p.net + share + extra };
        });
        return endRound({ ...s, players, pool: 0 }, 'laps');
    }
    s = { ...s, turn: (s.turn + 1) % n, phase: 'bet' };
    return dealPair(s, rnd);
}

function endRound(st, reason) {
    const best = Math.max(...st.players.map((p) => p.net));
    const winners = st.players.map((p, i) => (p.net === best && best > 0 ? i : -1)).filter((i) => i >= 0);
    return { ...st, phase: 'over', pair: null, third: null, result: { reason, winners } };
}

// --------------------------------------------------------------------------------------------- bots

/** How much bot `i` bets on the current pair (0 = pass). skill 0..1. */
export function botBet(st, { skill = 0.7, rnd = Math.random } = {}) {
    if (!canBet(st)) return 0;
    const o = odds(st.pair, st.deck);
    // expected value per chip bet: win 1, lose 1, post costs 2
    const ev = o.between - o.outside - 2 * o.post;
    const noise = (rnd() - 0.5) * 0.25 * (1 - skill);
    const edge = ev + noise;
    if (edge <= 0.02) return rnd() < 0.06 * (1 - skill) ? minBet(st) : 0; // an occasional cheeky small bet
    const max = maxBet(st);
    const frac = Math.min(1, edge * (0.9 + skill * 1.4));
    const amt = Math.round((minBet(st) + (max - minBet(st)) * frac) / st.boot) * st.boot;
    return Math.max(minBet(st), Math.min(max, amt));
}
