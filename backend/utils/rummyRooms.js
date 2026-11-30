// Online 13-card rummy rooms ("play with friends"). Server-authoritative: the deck,
// hands, turn order, timers, declaration checks and scoring all live here.
// Hands are NEVER broadcast — every seat gets its own view via io.to(socketId).
// State is kept in TABLES (not in DB.rooms) so the generic room broadcast can't leak it.
const E = require('./rummyEngine');

const TURN_SECS = 60;
const OFFLINE_SECS = 15;      // a disconnected player's turn is auto-played after this
const OFFLINE_DROP_AFTER = 2; // ...and they are dropped after this many auto turns
const MAX_SEATS = 6;
const MAX_TURNS = 400;
const BOT_NAMES = [
  ['Arjun', 'a4'], ['Meera', 'a9'], ['Kabir', 'a6'], ['Isha', 'a11'], ['Rohan', 'a5'], ['Zara', 'a12'], ['Dev', 'a7'], ['Tara', 'a14'],
];
const SEAT_COLORS = ['#facc15', '#22d3ee', '#f472b6', '#a78bfa', '#60a5fa', '#fb923c'];

module.exports = function createRummy({ io, DB, recordWin }) {
  const TABLES = {};

  const seatColor = (t) => SEAT_COLORS.find((c) => !t.seats.some((s) => s.color === c)) || '#94a3b8';
  const newSeat = (t, u, bot) => ({
    id: u.id, name: String(u.name || 'Player').slice(0, 14), avatar: u.avatar || null, bot: !!bot,
    color: seatColor(t), socketId: bot ? null : u.socketId || null, connected: !bot ? !!u.socketId : true,
    hand: [], status: 'waiting', turns: 0, penalty: 0, declared: null, wrongReason: '', total: 0, autoTurns: 0,
    skill: 0.7 + Math.random() * 0.15,
  });

  function getTable(code) {
    const room = DB.rooms[code];
    if (!room || room.gameType !== 'rummy') return null;
    if (!TABLES[code]) {
      TABLES[code] = {
        code, hostId: room.hostId, phase: 'lobby', round: 0, seats: [], deck: [], open: [], cut: null, wr: 0,
        turn: 0, step: 'draw', turnStart: 0, turnSecs: TURN_SECS, drawnOpenId: null, totalTurns: 0,
        timer: null, botTimer: null, seq: 0, event: null, results: null, bounty: null,
      };
    }
    return TABLES[code];
  }

  // ── views ────────────────────────────────────────────────────
  const publicSeat = (s) => ({
    id: s.id, name: s.name, avatar: s.avatar, bot: s.bot, color: s.color, connected: s.connected,
    count: s.hand.length, status: s.status, turns: s.turns, penalty: s.penalty, total: s.total,
  });
  function viewFor(t, s) {
    const open = t.open.slice(-2);
    return {
      code: t.code, hostId: t.hostId, phase: t.phase, round: t.round,
      seats: t.seats.map(publicSeat), me: s ? s.id : null,
      hand: s ? s.hand : [],
      open, deckCount: t.deck.length, cut: t.cut, wr: t.wr, bounty: t.bounty,
      turn: t.phase === 'play' ? t.seats[t.turn] && t.seats[t.turn].id : null, step: t.step,
      turnSecs: t.turnSecs, turnLeft: t.phase === 'play' ? Math.max(0, t.turnStart + t.turnSecs * 1000 - Date.now()) : 0,
      drawnOpenId: t.seats[t.turn] && s && t.seats[t.turn].id === s.id ? t.drawnOpenId : null,
      event: t.event, results: t.results, maxSeats: MAX_SEATS,
    };
  }
  function push(t) {
    for (const s of t.seats) {
      if (s.bot || !s.socketId) continue;
      io.to(s.socketId).emit('rummyState', viewFor(t, s));
    }
  }
  const setEvent = (t, ev) => { t.seq++; t.event = { seq: t.seq, ...ev }; };

  // ── round flow ───────────────────────────────────────────────
  const clearTimers = (t) => { clearTimeout(t.timer); clearTimeout(t.botTimer); t.timer = null; t.botTimer = null; };
  const active = (t) => t.seats.filter((s) => s.status === 'active');

  function startRound(t) {
    clearTimers(t);
    if (t.seats.length < 2) return false;
    const deck = E.buildDeck();
    const cut = deck.pop();
    const wr = cut.joker ? 1 : cut.r;
    t.round++;
    t.deck = deck; t.cut = cut; t.wr = wr; t.open = [];
    t.seats.forEach((s) => { s.hand = []; s.status = 'active'; s.turns = 0; s.penalty = 0; s.declared = null; s.wrongReason = ''; s.autoTurns = 0; });
    for (let k = 0; k < 13; k++) t.seats.forEach((s) => s.hand.push(t.deck.pop()));
    t.open.push(t.deck.pop());
    const ranks = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].filter((r) => r !== wr);
    t.bounty = { r: ranks[Math.floor(Math.random() * ranks.length)], s: E.SUITS[Math.floor(Math.random() * 4)] };
    t.phase = 'play'; t.results = null; t.totalTurns = 0;
    t.turn = (t.round - 1) % t.seats.length;
    setEvent(t, { type: 'deal' });
    beginTurn(t, 4500); // leave time for the deal animation
    return true;
  }

  function beginTurn(t, extraDelay = 0) {
    clearTimers(t);
    if (t.phase !== 'play') return;
    if (active(t).length <= 1) { endRound(t, t.seats.indexOf(active(t)[0]), 'last'); return; }
    const s = t.seats[t.turn];
    t.step = 'draw';
    t.drawnOpenId = null;
    const offline = !s.bot && !s.connected;
    t.turnSecs = offline ? OFFLINE_SECS : TURN_SECS;
    t.turnStart = Date.now() + extraDelay;
    push(t);
    if (s.bot) t.botTimer = setTimeout(() => botTurn(t, s), extraDelay + 1400 + Math.random() * 1200);
    else t.timer = setTimeout(() => timeUp(t, s), extraDelay + t.turnSecs * 1000);
  }

  function nextTurn(t) {
    if (t.phase !== 'play') return;
    if (active(t).length <= 1) { endRound(t, t.seats.indexOf(active(t)[0]), 'last'); return; }
    let i = t.turn;
    do { i = (i + 1) % t.seats.length; } while (t.seats[i].status !== 'active');
    t.turn = i;
    t.totalTurns++;
    if (t.totalTurns > MAX_TURNS) { endRound(t, -1, 'limit'); return; }
    beginTurn(t);
  }

  function draw(t, s, src) {
    if (src === 'closed' && !t.deck.length) {
      const top = t.open.pop();
      t.deck = E.shuffle(t.open);
      t.open = top ? [top] : [];
    }
    const card = src === 'open' ? t.open.pop() : t.deck.pop();
    if (!card) return null;
    s.hand.push(card);
    t.drawnOpenId = src === 'open' ? card.id : null;
    t.step = 'discard';
    setEvent(t, { type: 'draw', seat: s.id, src, card: src === 'open' ? card : null });
    return card;
  }
  function discard(t, s, id) {
    const i = s.hand.findIndex((c) => c.id === id);
    if (i < 0) return null;
    const [card] = s.hand.splice(i, 1);
    t.open.push(card);
    s.turns++;
    setEvent(t, { type: 'discard', seat: s.id, card });
    return card;
  }
  function drop(t, s, why = 'drop') {
    s.status = 'dropped';
    s.penalty = s.turns === 0 ? 20 : 40;
    setEvent(t, { type: 'drop', seat: s.id, why });
  }

  function declare(t, s, finishId, groupIds) {
    const card = discard(t, s, finishId);
    if (!card) return false;
    const byId = Object.fromEntries(s.hand.map((c) => [c.id, c]));
    const seen = new Set();
    let groups = (Array.isArray(groupIds) ? groupIds : []).map((g) => (Array.isArray(g) ? g : []).map((id) => {
      if (seen.has(id) || !byId[id]) return null;
      seen.add(id);
      return byId[id];
    }).filter(Boolean)).filter((g) => g.length);
    const missing = s.hand.filter((c) => !seen.has(c.id));
    if (missing.length) groups = [...groups, missing];
    const chk = E.checkDeclaration(groups, t.wr);
    s.declared = groups;
    if (chk.valid) {
      setEvent(t, { type: 'declare', seat: s.id, card, valid: true });
      push(t);
      clearTimers(t);
      t.timer = setTimeout(() => endRound(t, t.seats.indexOf(s), 'declare'), 1300);
      return true;
    }
    s.status = 'wrong';
    s.penalty = 80;
    s.wrongReason = chk.reason;
    setEvent(t, { type: 'declare', seat: s.id, card, valid: false, reason: chk.reason });
    nextTurn(t);
    return true;
  }

  function endRound(t, wi, how) {
    clearTimers(t);
    if (t.phase !== 'play') return;
    const info = {};
    const scoreOf = (i) => (info[i] ||= E.deadwoodInfo(t.seats[i].hand, t.wr));
    if (wi == null || wi < 0) {
      let best = Infinity;
      t.seats.forEach((s, i) => { if (s.status !== 'active') return; const d = scoreOf(i).pts; if (d < best) { best = d; wi = i; } });
      if (wi == null || wi < 0) wi = 0;
    }
    const isB = (c) => t.bounty && !c.joker && c.r === t.bounty.r && c.s === t.bounty.s;
    const rows = t.seats.map((s, i) => {
      let pts = 0, groups = null, status = s.status;
      if (i === wi) { status = 'winner'; groups = s.declared || scoreOf(i).groups; }
      else if (s.status === 'dropped' || s.status === 'wrong' || s.status === 'left') { pts = s.penalty; groups = s.status === 'wrong' ? s.declared : null; }
      else { const r = scoreOf(i); pts = r.pts; groups = r.groups; status = 'lost'; }
      let bounty = false;
      if (groups && (status === 'winner' || status === 'lost')) {
        const ok = E.meldedIds(groups, t.wr);
        bounty = groups.flat().some((c) => ok.has(c.id) && isB(c));
      }
      return { id: s.id, name: s.name, avatar: s.avatar, color: s.color, bot: s.bot, status, pts, groups, reason: s.wrongReason, bounty };
    });
    const pot = rows.reduce((a, r) => a + r.pts, 0);
    rows.forEach((r, i) => {
      r.chips = (i === wi ? pot : -r.pts) + (r.bounty ? 30 : 0);
      t.seats[i].total += r.chips;
      r.total = t.seats[i].total;
    });
    const w = t.seats[wi];
    if (w && !w.bot) recordWin(w.id);
    t.phase = 'over';
    t.results = { round: t.round, wi, winnerId: w ? w.id : null, how, rows, wr: t.wr, cut: t.cut, bounty: t.bounty };
    setEvent(t, { type: 'over' });
    push(t);
  }

  // ── automatic play (bots, time-outs, disconnected seats) ─────
  function botTurn(t, s) {
    if (t.phase !== 'play' || t.seats[t.turn] !== s) return;
    const choice = E.botDrawChoice(s.hand, t.wr, t.open[t.open.length - 1], s.turns, s.skill);
    if (choice === 'drop') { drop(t, s); nextTurn(t); return; }
    if (!draw(t, s, choice)) { endRound(t, -1, 'limit'); return; }
    push(t);
    t.botTimer = setTimeout(() => {
      if (t.phase !== 'play' || t.seats[t.turn] !== s) return;
      const act = E.botAfterDraw(s.hand, t.wr, t.drawnOpenId, s.skill);
      if (act.declare) { declare(t, s, act.declare.finishId, act.declare.groups.map((g) => g.map((c) => c.id))); return; }
      discard(t, s, act.discard);
      nextTurn(t);
    }, 1100 + Math.random() * 900);
  }

  function timeUp(t, s) {
    if (t.phase !== 'play' || t.seats[t.turn] !== s) return;
    if (!s.connected) {
      s.autoTurns++;
      if (s.autoTurns > OFFLINE_DROP_AFTER) { drop(t, s, 'offline'); nextTurn(t); return; }
    }
    if (t.step === 'draw' && !draw(t, s, 'closed')) { endRound(t, -1, 'limit'); return; }
    const opts = E.discardOptions(s.hand, t.wr, t.drawnOpenId);
    const pick = opts[0] ? opts[0].card.id : s.hand.find((c) => c.id !== t.drawnOpenId).id;
    discard(t, s, pick);
    setEvent(t, { type: 'discard', seat: s.id, card: t.open[t.open.length - 1], auto: true });
    nextTurn(t);
  }

  // ── seats ────────────────────────────────────────────────────
  function removeSeat(t, id) {
    const i = t.seats.findIndex((s) => s.id === id);
    if (i < 0) return;
    const s = t.seats[i];
    if (t.phase === 'play' && s.status === 'active') {
      const wasTurn = t.turn === i;
      s.status = 'left';
      s.penalty = s.turns === 0 ? 20 : 40;
      setEvent(t, { type: 'drop', seat: s.id, why: 'left' });
      if (wasTurn) { nextTurn(t); return; }
      if (active(t).length <= 1) { endRound(t, t.seats.indexOf(active(t)[0]), 'last'); return; }
      push(t);
      return;
    }
    if (t.phase === 'play') { s.socketId = null; s.connected = false; push(t); return; } // keep their row for this round
    t.seats.splice(i, 1);
    if (t.turn >= t.seats.length) t.turn = 0;
    push(t);
  }
  function fixHost(t) {
    const room = DB.rooms[t.code];
    if (t.seats.some((s) => s.id === t.hostId && !s.bot && s.status !== 'left')) return;
    const h = t.seats.find((s) => !s.bot && s.status !== 'left' && s.connected) || t.seats.find((s) => !s.bot && s.status !== 'left');
    if (h) { t.hostId = h.id; if (room) room.hostId = h.id; }
  }
  function dropEmpty(t) {
    if (t.seats.some((s) => !s.bot && s.status !== 'left' && s.connected)) return false;
    clearTimers(t);
    delete TABLES[t.code];
    return true;
  }

  // ── socket handlers ──────────────────────────────────────────
  function attach(socket) {
    const ok = (roomCode, userId) => {
      const t = getTable(roomCode);
      const s = t && t.seats.find((x) => x.id === userId && !x.bot);
      return t && s ? { t, s } : null;
    };
    const isTurn = (t, s, step) => t.phase === 'play' && t.seats[t.turn] === s && s.status === 'active' && (!step || t.step === step);
    const deny = (msg) => socket.emit('rummyError', msg);

    socket.on('rummyHello', ({ roomCode, userId }) => {
      const t = getTable(roomCode);
      const u = DB.users[userId];
      if (!t || !u) { socket.emit('rummyGone'); return; }
      u.socketId = socket.id;
      socket.join(roomCode);
      let s = t.seats.find((x) => x.id === userId && !x.bot);
      if (!s) {
        if (t.seats.length >= MAX_SEATS) { deny('This table is full (6 players).'); socket.emit('rummyGone'); return; }
        s = newSeat(t, u, false);
        if (t.phase !== 'lobby') s.status = 'waiting';
        t.seats.push(s);
        if (!t.seats.some((x) => x.id === t.hostId)) t.hostId = userId;
      }
      s.socketId = socket.id;
      s.connected = true;
      s.autoTurns = 0;
      if (u.avatar) s.avatar = u.avatar;
      // reconnecting during your own off-line turn gives you a fresh clock
      if (t.phase === 'play' && t.seats[t.turn] === s && t.turnSecs === OFFLINE_SECS) {
        clearTimeout(t.timer);
        t.turnSecs = TURN_SECS;
        t.turnStart = Date.now();
        t.timer = setTimeout(() => timeUp(t, s), TURN_SECS * 1000);
      }
      push(t);
    });

    socket.on('rummyAddBot', ({ roomCode, userId }) => {
      const t = getTable(roomCode);
      if (!t || t.hostId !== userId || t.phase !== 'lobby') return;
      if (t.seats.length >= MAX_SEATS) { deny('The table is full.'); return; }
      const free = BOT_NAMES.filter(([n]) => !t.seats.some((s) => s.name === n));
      const [name, avatar] = free[Math.floor(Math.random() * free.length)] || ['Bot', '🤖'];
      t.seats.push(newSeat(t, { id: `bot_${Date.now()}_${Math.floor(Math.random() * 1e4)}`, name, avatar }, true));
      push(t);
    });
    socket.on('rummyRemoveBot', ({ roomCode, userId, botId }) => {
      const t = getTable(roomCode);
      if (!t || t.hostId !== userId || t.phase === 'play') return;
      const i = t.seats.findIndex((s) => s.id === botId && s.bot);
      if (i >= 0) { t.seats.splice(i, 1); push(t); }
    });

    socket.on('rummyStart', ({ roomCode, userId }) => {
      const t = getTable(roomCode);
      if (!t || t.hostId !== userId || t.phase === 'play') return;
      t.seats = t.seats.filter((s) => s.bot || s.connected);
      if (t.seats.length < 2) { deny('Need at least 2 players — invite a friend or add a bot.'); return; }
      startRound(t);
    });

    socket.on('rummyDraw', ({ roomCode, userId, src }) => {
      const x = ok(roomCode, userId);
      if (!x || !isTurn(x.t, x.s, 'draw')) return;
      const { t, s } = x;
      if (src === 'open') {
        const top = t.open[t.open.length - 1];
        if (!top) return;
        if (E.isJoker(top, t.wr)) { deny("Jokers can't be picked from the open pile"); return; }
      }
      if (!draw(t, s, src === 'open' ? 'open' : 'closed')) { endRound(t, -1, 'limit'); return; }
      s.autoTurns = 0;
      push(t);
    });

    socket.on('rummyDiscard', ({ roomCode, userId, cardId }) => {
      const x = ok(roomCode, userId);
      if (!x || !isTurn(x.t, x.s, 'discard')) return;
      const { t, s } = x;
      if (cardId === t.drawnOpenId) { deny("You can't discard the card you just picked from the open pile"); push(t); return; }
      if (!discard(t, s, cardId)) return;
      nextTurn(t);
    });

    socket.on('rummyDeclare', ({ roomCode, userId, finishId, groups }) => {
      const x = ok(roomCode, userId);
      if (!x || !isTurn(x.t, x.s, 'discard')) return;
      if (finishId === x.t.drawnOpenId) { deny("You can't finish with the card you just picked"); return; }
      declare(x.t, x.s, finishId, groups);
    });

    socket.on('rummyDrop', ({ roomCode, userId }) => {
      const x = ok(roomCode, userId);
      if (!x || !isTurn(x.t, x.s, 'draw')) return;
      drop(x.t, x.s);
      nextTurn(x.t);
    });

    socket.on('rummyNext', ({ roomCode, userId }) => {
      const t = getTable(roomCode);
      if (!t || t.hostId !== userId || t.phase !== 'over') return;
      t.seats = t.seats.filter((s) => s.bot || (s.connected && s.status !== 'left'));
      if (t.seats.filter((s) => !s.bot).length < 1 || t.seats.length < 2) {
        t.phase = 'lobby';
        push(t);
        deny('Need at least 2 players for the next round.');
        return;
      }
      startRound(t);
    });

    // Voice relay: friends on different mobile networks can't always connect peer-to-peer,
    // so ~100 ms μ-law audio frames go through the server to the rest of the table.
    // Only seated players may talk; frames are size-capped and rate-limited; volatile = drop if a
    // listener is behind (late audio is worse than lost audio).
    let voiceWindow = 0, voiceCount = 0;
    socket.on('rummyVoice', ({ roomCode, userId, data }) => {
      const x = ok(roomCode, userId);
      if (!x || x.s.socketId !== socket.id || !socket.rooms.has(roomCode)) return;
      if (!data || !(data.byteLength > 0) || data.byteLength > 4000) return;
      const now = Date.now();
      if (now - voiceWindow > 1000) { voiceWindow = now; voiceCount = 0; }
      if (++voiceCount > 20) return;
      socket.to(roomCode).volatile.emit('rummyVoice', { userId, data });
    });

    socket.on('rummyLeave', ({ roomCode, userId }) => {
      const t = getTable(roomCode);
      const room = DB.rooms[roomCode];
      socket.leave(roomCode);
      if (room) room.players = room.players.filter((p) => p.id !== userId);
      if (!t) return;
      removeSeat(t, userId);
      const s = t.seats.find((x) => x.id === userId);
      if (s) { s.socketId = null; s.connected = false; }
      fixHost(t);
      if (!dropEmpty(t)) push(t);
      if (room && !room.players.length) delete DB.rooms[roomCode];
    });
  }

  function onDisconnect(socketId) {
    for (const t of Object.values(TABLES)) {
      const s = t.seats.find((x) => !x.bot && x.socketId === socketId);
      if (!s) continue;
      s.connected = false;
      s.socketId = null;
      if (t.phase === 'lobby') {
        // give them a minute to come back before freeing the seat
        setTimeout(() => {
          if (TABLES[t.code] !== t || s.connected || t.phase !== 'lobby') return;
          t.seats = t.seats.filter((x) => x !== s);
          fixHost(t);
          if (!dropEmpty(t)) push(t);
        }, 60000);
      } else if (t.phase === 'play' && t.seats[t.turn] === s && t.turnSecs === TURN_SECS) {
        // their turn: shorten the clock to the offline grace period
        clearTimeout(t.timer);
        const left = Math.max(0, t.turnStart + TURN_SECS * 1000 - Date.now());
        const wait = Math.min(left, OFFLINE_SECS * 1000);
        t.turnSecs = OFFLINE_SECS;
        t.turnStart = Date.now() + wait - OFFLINE_SECS * 1000;
        t.timer = setTimeout(() => timeUp(t, s), wait);
      }
      fixHost(t);
      push(t);
      setTimeout(() => { if (TABLES[t.code] === t) dropEmpty(t); }, 5 * 60000);
    }
  }

  return { attach, onDisconnect, TABLES };
};
