// One coin wallet for every game (server-authoritative).
//   - 1000 free coins on the first connect of each day (India time)
//   - every finished game costs 10 coins; a win / finished level pays +50
//   - Rummy tables, spin and missions move coins in the same wallet, within limits
// Moves are only accepted from the socket that the player connected with
// (socket.data.userId), never from a user id the app sends.
const IST = 330 * 60 * 1000;
const istDay = (t = Date.now()) => new Date(t + IST).toISOString().slice(0, 10);
const istDayStartISO = () => new Date(Date.parse(`${istDay()}T00:00:00Z`) - IST).toISOString();

const DAILY = 1000;
const PLAY_FEE = 10;
const WIN_PAY = 50;
const SETTLE_GAP_MS = 8000;           // one finished game per 8 s per player
const RUMMY_MAX_MOVE = 60000;         // biggest single Rummy move (6 players x top-table pot)
const RUMMY_DAILY_GAIN_CAP = 200000;  // most Rummy can pay out in a day
const RUMMY_KINDS = { entry: -1, loss: -1, win: 1, bonus: 1, spin: 1, mission: 1 };

const cleanGame = (g) => String(g || 'Game').replace(/[^\w &'-]/g, '').slice(0, 24) || 'Game';

module.exports = function createWallet({ DB, io, store, addTransaction }) {
  const lastSettle = new Map();   // userId -> ms
  const rummyDay = new Map();     // userId -> { day, gained, spin, missions }

  const push = (u) => { if (u.socketId) io.to(u.socketId).emit('walletUpdate', u.walletBalance); };
  const move = (u, delta, desc) => {
    if (!delta) return;
    u.walletBalance = Math.max(0, Math.round((Number(u.walletBalance) || 0) + delta));
    addTransaction(u.id, delta > 0 ? 'credit' : 'debit', Math.abs(delta), desc);
    store.savePlayer(u);
  };

  // Daily bonus: claimed once per India day; survives restarts by checking the ledger.
  async function claimDaily(u) {
    const day = istDay();
    if (!u || u.lastDaily === day) return 0;
    u.lastDaily = day;                       // claim first so parallel connects can't double it
    if (store.enabled()) {
      try {
        if (await store.hasTxSince(u.id, 'Daily login bonus', istDayStartISO())) return 0;
      } catch (err) {
        console.error('[wallet] daily check failed:', err.message);
        u.lastDaily = null;                   // try again on the next connect
        return 0;
      }
    }
    move(u, DAILY, 'Daily login bonus');
    push(u);
    return DAILY;
  }

  // A finished game: -10, and +50 for a win / finished level.
  function settle(u, { game, result }) {
    const now = Date.now();
    if (now - (lastSettle.get(u.id) || 0) < SETTLE_GAP_MS) return { ok: false, error: 'Too fast' };
    lastSettle.set(u.id, now);
    const name = cleanGame(game);
    const fee = Math.min(PLAY_FEE, Math.max(0, Number(u.walletBalance) || 0));
    move(u, -fee, `Played ${name}`);
    const won = result === 'win' || result === 'best' || result === 'level';
    if (won) move(u, WIN_PAY, `Won ${name}`);
    push(u);
    return { ok: true, fee, paid: won ? WIN_PAY : 0, balance: u.walletBalance };
  }

  // Rummy table money (entry, round result, spin, missions) in the same wallet.
  function rummyMove(u, { delta, kind }) {
    const sign = RUMMY_KINDS[kind];
    let d = Math.round(Number(delta) || 0);
    if (!sign || !d || Math.sign(d) !== sign || Math.abs(d) > RUMMY_MAX_MOVE) return { ok: false, error: 'Bad move' };
    const day = istDay();
    let r = rummyDay.get(u.id);
    if (!r || r.day !== day) { r = { day, gained: 0, spin: 0, missions: 0 }; rummyDay.set(u.id, r); }
    if (d > 0) {
      if (kind === 'spin' && (r.spin >= 1 || d > 1000)) return { ok: false, error: 'Spin already used today' };
      if (kind === 'mission' && (r.missions >= 5 || d > 1000)) return { ok: false, error: 'Missions done for today' };
      if (r.gained + d > RUMMY_DAILY_GAIN_CAP) return { ok: false, error: 'Daily Rummy limit reached' };
      r.gained += d;
      if (kind === 'spin') r.spin += 1;
      if (kind === 'mission') r.missions += 1;
    } else {
      d = -Math.min(-d, Math.max(0, Number(u.walletBalance) || 0));   // never below zero
    }
    const label = { entry: 'Rummy table entry', loss: 'Rummy round', win: 'Rummy win', bonus: 'Rummy bonus', spin: 'Rummy daily spin', mission: 'Rummy mission' }[kind];
    move(u, d, label);
    push(u);
    return { ok: true, balance: u.walletBalance };
  }

  function attach(socket) {
    const me = () => DB.users[socket.data.userId];
    socket.on('walletSettle', (payload, ack) => {
      const u = me();
      const res = u ? settle(u, payload || {}) : { ok: false, error: 'Not connected' };
      if (typeof ack === 'function') ack(res);
    });
    socket.on('walletRummy', (payload, ack) => {
      const u = me();
      const res = u ? rummyMove(u, payload || {}) : { ok: false, error: 'Not connected' };
      if (typeof ack === 'function') ack(res);
    });
  }

  return { attach, claimDaily, PLAY_FEE, DAILY, WIN_PAY };
};
