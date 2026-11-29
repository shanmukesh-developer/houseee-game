// Rummy meta progress (practice chips only): level/XP, trophies, daily spin, missions.
export const CHIP_KEY = 'sv_rummy_chips';
export const START_CHIPS = 1000;
const PROFILE_KEY = 'sv_rummy_profile';
const MISSION_KEY = 'sv_rummy_missions';
const SPIN_KEY = 'sv_rummy_spin';

const read = (k, fb) => {
    try { const v = JSON.parse(localStorage.getItem(k)); return v ?? fb; } catch { return fb; }
};
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } };

export const todayKey = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function readChips() {
    try {
        const v = parseInt(localStorage.getItem(CHIP_KEY), 10);
        return Number.isFinite(v) && v >= 0 ? v : START_CHIPS;
    } catch { return START_CHIPS; }
}
export function writeChips(v) { try { localStorage.setItem(CHIP_KEY, String(v)); } catch { /* ignore */ } }

export const xpForLevel = (lv) => 100 + (lv - 1) * 60;

export function loadProfile() {
    const p = read(PROFILE_KEY, null) || {};
    return { level: p.level || 1, xp: p.xp || 0, trophies: p.trophies || 0, games: p.games || 0, wins: p.wins || 0 };
}
export function saveProfile(p) { write(PROFILE_KEY, p); }

// add XP → { profile, levelsGained }
export function addXp(p, amount) {
    let { level, xp } = p;
    xp += amount;
    let gained = 0;
    while (xp >= xpForLevel(level)) { xp -= xpForLevel(level); level++; gained++; }
    return { profile: { ...p, level, xp }, levelsGained: gained };
}

// ── tables ──────────────────────────────────────────────────────
export const TIERS = [
    { id: 'starter', name: 'Starter', level: 1, entry: 200, trophies: 5, stake: 1, theme: ['#34d399', '#047857', '#022c22'] },
    { id: 'pro', name: 'Pro', level: 3, entry: 600, trophies: 10, stake: 3, theme: ['#60a5fa', '#1d4ed8', '#0b1a4a'] },
    { id: 'royal', name: 'Royal', level: 6, entry: 1500, trophies: 15, stake: 8, theme: ['#f5c451', '#b45309', '#3b1d00'] },
];
// chips you must hold to sit at a tier (13-card mode can lose up to 80 points × stake)
export const tierMin = (tier, mode) => (mode === 'meld' ? tier.entry : 80 * tier.stake);

// ── daily spin ──────────────────────────────────────────────────
export const SPIN_PRIZES = [100, 250, 150, 500, 200, 1000, 300, 400];
export const canSpinToday = () => read(SPIN_KEY, '') !== todayKey();
export const markSpun = () => write(SPIN_KEY, todayKey());
export function msToMidnight() {
    const d = new Date();
    const m = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
    return m - d;
}

// ── missions (reset daily) ──────────────────────────────────────
export const MISSIONS = [
    { id: 'lay5', text: 'Lay 5 melds', event: 'lay', goal: 5, reward: 300 },
    { id: 'add4', text: 'Add 4 cards to table melds', event: 'add', goal: 4, reward: 200 },
    { id: 'swap1', text: 'Swap a joker from the table', event: 'swap', goal: 1, reward: 250 },
    { id: 'play3', text: 'Play 3 games', event: 'play', goal: 3, reward: 200 },
    { id: 'win2', text: 'Win 2 games', event: 'win', goal: 2, reward: 500 },
];
export function loadMissions() {
    const m = read(MISSION_KEY, null);
    if (!m || m.date !== todayKey()) return { date: todayKey(), progress: {}, claimed: {} };
    return { date: m.date, progress: m.progress || {}, claimed: m.claimed || {} };
}
export function trackMission(event, n = 1) {
    const m = loadMissions();
    m.progress[event] = (m.progress[event] || 0) + n;
    write(MISSION_KEY, m);
}
export function claimMission(id) {
    const m = loadMissions();
    m.claimed[id] = true;
    write(MISSION_KEY, m);
    return m;
}
export const claimableCount = (m) => MISSIONS.filter((x) => !m.claimed[x.id] && (m.progress[x.event] || 0) >= x.goal).length;
