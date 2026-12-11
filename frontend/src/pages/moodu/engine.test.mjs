// Rules checks for the Moodu Mukkalu pool engine: node frontend/src/pages/moodu/engine.test.mjs
import assert from 'node:assert/strict';
import { judge, gap, odds, buildDeck, newRound, play, next, botBet, maxBet, minBet, MAX_LAPS } from './engine.js';

const c = (r, s = 'S') => ({ id: `${s}${r}`, r, s });
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok', name); };
let seed = 11;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const seats = () => [0, 1, 2, 3].map((i) => ({ id: `p${i}`, name: `P${i}`, avatar: 'a1', bot: i > 0, chips: 1000 }));
const total = (st) => st.players.reduce((a, p) => a + p.chips, 0) + st.pool;

t('between, outside and post', () => {
    assert.equal(judge([c(3), c(10)], c(7)), 'between');
    assert.equal(judge([c(10), c(3)], c(7)), 'between', 'order of the pair does not matter');
    assert.equal(judge([c(3), c(10)], c(12)), 'outside');
    assert.equal(judge([c(3), c(10)], c(1)), 'outside', 'ace is 1');
    assert.equal(judge([c(3), c(10)], c(3, 'H')), 'post');
    assert.equal(judge([c(3), c(10)], c(10, 'D')), 'post');
});
t('gap', () => {
    assert.equal(gap([c(1), c(13)]), 11);
    assert.equal(gap([c(5), c(6)]), 0);
    assert.equal(gap([c(8), c(8, 'H')]), 0);
});
t('odds add up to 1', () => {
    const o = odds([c(2), c(12)], buildDeck());
    assert.ok(Math.abs(o.between + o.outside + o.post - 1) < 1e-9);
    assert.ok(o.between > 0.6);
});
t('round starts with everyone paying the boot, pair always has a gap', () => {
    const st = newRound(seats(), { boot: 10, rnd });
    assert.equal(st.pool, 40);
    assert.equal(st.players[0].chips, 990);
    assert.ok(gap(st.pair) > 0);
});
t('win takes from the pool, loss and post pay into it', () => {
    let st = newRound(seats(), { boot: 10, rnd });
    st = { ...st, pair: [c(2), c(12)], deck: [c(7), ...st.deck] };
    let s = play(st, 30, { rnd });
    assert.equal(s.outcome, 'between');
    assert.equal(s.players[0].chips, 990 + 30);
    assert.equal(s.pool, 10, 'bet is capped by the pool (40) and paid from it');
    st = { ...st, pair: [c(2), c(5)], deck: [c(9), ...st.deck] };
    s = play(st, 20, { rnd });
    assert.equal(s.outcome, 'outside');
    assert.equal(s.pool, 60);
    st = { ...st, pair: [c(2), c(5)], deck: [c(5, 'H'), ...st.deck] };
    s = play(st, 20, { rnd });
    assert.equal(s.outcome, 'post');
    assert.equal(s.players[0].chips, 990 - 40, 'post pays double');
    assert.equal(total(s), 4000);
});
t('bet limits', () => {
    const st = newRound(seats(), { boot: 10, rnd });
    assert.equal(minBet(st), 10);
    assert.equal(maxBet(st), 40, 'never more than the pool');
    const s = play(st, 999, { rnd });
    assert.ok(s.bet <= 40);
    const p = play(st, 0, { rnd });
    assert.equal(p.outcome, 'pass');
    assert.equal(total(p), 4000);
});
t('bots play 400 rounds: chips conserved, rounds always end', () => {
    for (let r = 0; r < 400; r++) {
        let st = newRound(seats(), { boot: 10, starter: r % 4, rnd });
        let guard = 0;
        while (st.phase !== 'over' && guard++ < 200) {
            st = play(st, botBet(st, { skill: 0.7, rnd }), { rnd });
            assert.equal(total(st), 4000, 'chips conserved after a bet');
            st = next(st, { rnd });
        }
        assert.equal(st.phase, 'over');
        assert.ok(st.turnsTaken <= 4 * MAX_LAPS);
        assert.equal(total(st), 4000);
        assert.ok(st.players.every((p) => p.chips >= 0));
    }
});
t('bots pass on a narrow pair and bet on a wide one', () => {
    const st = newRound(seats(), { boot: 10, rnd });
    assert.equal(botBet({ ...st, pair: [c(6), c(8)] }, { skill: 1, rnd: () => 0.5 }), 0);
    assert.ok(botBet({ ...st, pair: [c(1), c(13)] }, { skill: 1, rnd: () => 0.5 }) > 0);
});
console.log(`\n${n} checks passed`);
