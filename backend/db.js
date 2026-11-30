// Persistence layer: Supabase Postgres (free tier).
// The game keeps players in memory for speed (DB.users) and this module
// mirrors them to Postgres. Without SUPABASE_URL / SUPABASE_SECRET_KEY the
// server still runs, but nothing survives a restart.
const { createClient } = require('@supabase/supabase-js');

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
const supabase = url && key ? createClient(url, key, { auth: { persistSession: false } }) : null;

const enabled = () => Boolean(supabase);

// Accounts made by automated tests (ids like test_a_..., user_test...). They never belong on
// a leaderboard, and the server removes them from the database when it starts.
const isTestId = (id) => /^(test_[a-z]_\d|user_testbal)/.test(String(id || ''));

// The `college` column is added by college_migration.sql. Until that has been
// run, upserts that include it fail; we then save without it and only try the
// column again every 10 minutes (so running the SQL later needs no restart).
let collegeMissingSince = 0;
const COLLEGE_RETRY_MS = 10 * 60 * 1000;
const collegeColumnUsable = () => !collegeMissingSince || Date.now() - collegeMissingSince > COLLEGE_RETRY_MS;
const errorText = (e) => `${e?.message || ''} ${e?.details || ''} ${e?.hint || ''}`;
const isMissingCollegeColumn = (e) => Boolean(e) && /college/i.test(errorText(e)) && /(column|schema cache)/i.test(errorText(e));
const markCollegeMissing = () => {
  if (collegeColumnUsable()) {
    console.warn('[db] players.college column is missing - saving players without it. Run college_migration.sql in Supabase.');
  }
  collegeMissingSince = Date.now();
};

// What we last wrote for each player, so we only write real changes.
const lastSaved = new Map();
const snapshot = (u) => JSON.stringify([u.name, Number(u.walletBalance) || 0, u.role || 'player', u.avatar || null, u.gamesPlayed || 0, u.gamesWon || 0, u.college || null]);
const toRow = (u) => ({
  id: u.id,
  name: String(u.name || 'Player').slice(0, 40),
  wallet_balance: Math.round((Number(u.walletBalance) || 0) * 100) / 100,
  role: u.role === 'admin' ? 'admin' : 'player',
  avatar: u.avatar || null,
  games_played: u.gamesPlayed || 0,
  games_won: u.gamesWon || 0,
  college: u.college ? String(u.college).slice(0, 40) : null,
  updated_at: new Date().toISOString(),
});
const withoutCollege = (row) => {
  const copy = { ...row };
  delete copy.college;
  return copy;
};
const fromRow = (r) => ({
  id: r.id,
  name: r.name,
  walletBalance: Number(r.wallet_balance),
  role: r.role,
  avatar: r.avatar,
  gamesPlayed: r.games_played,
  gamesWon: r.games_won,
  college: r.college || null,
  createdAt: r.created_at || null,
});

// Writes are chained so a transaction never lands before its player row.
let queue = Promise.resolve();
const enqueue = (fn) => {
  queue = queue.then(fn).catch((err) => console.error('[db]', err.message || err));
  return queue;
};

async function loadPlayers() {
  if (!supabase) return [];
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from('players').select('*').range(from, from + 999);
    if (error) throw error;
    data.forEach((r) => {
      const u = fromRow(r);
      lastSaved.set(u.id, snapshot(u));
      out.push(u);
    });
    if (data.length < 1000) break;
  }
  return out;
}

function savePlayer(user) {
  if (!supabase || !user || !user.id) return Promise.resolve();
  const snap = snapshot(user);
  if (lastSaved.get(user.id) === snap) return Promise.resolve();
  lastSaved.set(user.id, snap);
  const row = toRow(user);
  return enqueue(async () => {
    const tryCollege = collegeColumnUsable();
    let { error } = await supabase.from('players').upsert(tryCollege ? row : withoutCollege(row));
    if (error && tryCollege && isMissingCollegeColumn(error)) {
      // Column not created yet: retry once without it so nothing else is lost.
      markCollegeMissing();
      ({ error } = await supabase.from('players').upsert(withoutCollege(row)));
    } else if (!error && tryCollege && collegeMissingSince) {
      collegeMissingSince = 0;
      console.log('[db] players.college column found - colleges are saved again.');
    }
    if (error) { lastSaved.delete(user.id); throw error; }
  });
}

// Called on a timer: saves every player whose wallet/name changed.
function flushPlayers(users) {
  Object.values(users).forEach((u) => savePlayer(u));
  return queue;
}

function saveTransaction(user, tx) {
  if (!supabase || !user) return;
  savePlayer(user);
  enqueue(async () => {
    const { error } = await supabase.from('transactions').insert({
      user_id: tx.userId,
      type: tx.type,
      amount: tx.amount,
      description: tx.description,
      created_at: tx.date,
    });
    if (error) throw error;
  });
}

// Has this player got a ledger entry with this description since `sinceISO`? (daily bonus)
async function hasTxSince(userId, description, sinceISO) {
  if (!supabase) return false;
  await queue;
  const { data, error } = await supabase
    .from('transactions')
    .select('id')
    .eq('user_id', userId)
    .eq('description', description)
    .gte('created_at', sinceISO)
    .limit(1);
  if (error) throw error;
  return data.length > 0;
}

async function getLedger(userId) {
  if (!supabase) return null;
  await queue;
  const { data, error } = await supabase
    .from('transactions')
    .select('id,user_id,type,amount,description,created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw error;
  return data.map((t) => ({
    id: t.id, userId: t.user_id, type: t.type,
    amount: Number(t.amount), description: t.description, date: t.created_at,
  }));
}

// Top players: most wins first, then most coins.
async function getLeaderboard(limit = 50) {
  if (!supabase) return null;
  await queue;
  const { data, error } = await supabase
    .from('players')
    .select('*')
    .neq('role', 'admin')
    .order('games_won', { ascending: false })
    .order('wallet_balance', { ascending: false })
    .limit(limit + 60);
  if (error) throw error;
  return data.filter((r) => !isTestId(r.id)).slice(0, limit).map(fromRow);
}

// Permanently removes one player and their coin history (account deletion).
function deletePlayer(id) {
  lastSaved.delete(id);
  if (!supabase) return Promise.resolve();
  return enqueue(async () => {
    const tx = await supabase.from('transactions').delete().eq('user_id', id);
    if (tx.error) throw tx.error;
    const pl = await supabase.from('players').delete().eq('id', id);
    if (pl.error) throw pl.error;
  });
}

// Deletes test accounts and their wallet history. Returns how many players were removed.
async function purgeTestPlayers() {
  if (!supabase) return 0;
  const ids = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from('players').select('id').range(from, from + 999);
    if (error) throw error;
    data.forEach((r) => { if (isTestId(r.id)) ids.push(r.id); });
    if (data.length < 1000) break;
  }
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const tx = await supabase.from('transactions').delete().in('user_id', chunk);
    if (tx.error) throw tx.error;
    const pl = await supabase.from('players').delete().in('id', chunk);
    if (pl.error) throw pl.error;
  }
  ids.forEach((id) => lastSaved.delete(id));
  return ids.length;
}

// Every non-admin player that picked a college: [{ college, gamesWon, name, avatar }].
// Returns null when Supabase is off or the college column doesn't exist yet,
// so the caller falls back to the in-memory players.
async function getCollegePlayers() {
  if (!supabase || !collegeColumnUsable()) return null;
  await queue;
  const out = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await supabase
      .from('players')
      .select('id,college,games_won,name,avatar')
      .not('college', 'is', null)
      .neq('role', 'admin')
      .range(from, from + 999);
    if (error) {
      if (isMissingCollegeColumn(error)) { markCollegeMissing(); return null; }
      throw error;
    }
    data.filter((r) => !isTestId(r.id)).forEach((r) => out.push({ college: r.college, gamesWon: r.games_won || 0, name: r.name, avatar: r.avatar }));
    if (data.length < 1000) break;
  }
  return out;
}

module.exports = { enabled, isTestId, purgeTestPlayers, deletePlayer, hasTxSince, loadPlayers, savePlayer, flushPlayers, saveTransaction, getLedger, getLeaderboard, getCollegePlayers };
