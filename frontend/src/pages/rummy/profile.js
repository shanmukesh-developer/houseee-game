import { checkDeclaration, isJoker } from './engine';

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
    { id: 'lay5', text: 'Form or lay 5 valid melds', event: 'lay', goal: 5, reward: 300 },
    { id: 'add4', text: 'Make 4 pure sequences or meld adds', event: 'add', goal: 4, reward: 200 },
    { id: 'swap1', text: 'Swap a joker or win with Joker/Bounty', event: 'swap', goal: 1, reward: 250 },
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

export function countIndianMissions({ status, groups, wr, bounty }) {
    if (!groups || (status !== 'winner' && status !== 'lost')) return { lay: 0, add: 0, swap: 0 };
    const { kinds, pure, seqs } = checkDeclaration(groups, wr);
    if (!pure) return { lay: 0, add: 0, swap: 0 };
    const counted = seqs >= 2
        ? groups.filter((_, i) => kinds[i] !== 'invalid')
        : groups.filter((_, i) => kinds[i] === 'pure');
    const hasJoker = counted.some((g) => g.some((c) => isJoker(c, wr)));
    return {
        lay: counted.length,
        add: pure,
        swap: status === 'winner' && (bounty || hasJoker) ? 1 : 0,
    };
}

export function getNextGoal({ bountyWon = false, bountyBonus = 0, mode = 'meld', profile = null } = {}) {
    const missions = loadMissions();
    const ready = MISSIONS.find((m) => !missions.claimed[m.id] && (missions.progress[m.event] || 0) >= m.goal);
    if (ready) return `Daily Mission ready! Claim +${ready.reward} chips in Lobby`;

    const p = profile || loadProfile();
    const xpLeft = Math.max(1, xpForLevel(p.level) - p.xp);
    const pending = MISSIONS
        .filter((m) => !missions.claimed[m.id] && (missions.progress[m.event] || 0) < m.goal)
        .map((m) => {
            const prog = missions.progress[m.event] || 0;
            return { ...m, prog, rem: m.goal - prog, ratio: prog / m.goal };
        });

    const almost = pending.find((m) => m.prog > 0 && m.rem === 1);
    if (almost) {
        if (almost.event === 'play') return 'Play 1 more game to finish your Daily Mission!';
        if (almost.event === 'win') return 'Win 1 more game to finish your Daily Mission!';
        if (almost.event === 'lay') return `${mode === 'meld' ? 'Lay' : 'Form'} 1 more meld for +${almost.reward} Daily Mission!`;
        if (almost.event === 'add') return `${mode === 'meld' ? 'Add 1 card to a meld' : 'Make 1 pure sequence'} for +${almost.reward} Mission!`;
    }

    if (xpLeft <= 60) return `${xpLeft} XP to Level ${p.level + 1}!`;

    if (!bountyWon && bountyBonus > 0) {
        return mode === 'meld'
            ? `Next goal: Meld the ⭐ Bounty card first for +${bountyBonus} bonus!`
            : `Next goal: Win with the ⭐ Bounty card for +${bountyBonus} bonus!`;
    }

    if (pending.length) {
        pending.sort((a, b) => b.ratio - a.ratio || a.rem - b.rem);
        const top = pending[0];
        if (top.event === 'play') return `Play ${top.rem} more games to finish your Daily Mission!`;
        if (top.event === 'win') return `Win ${top.rem} more games for +${top.reward} Daily Mission!`;
        if (top.event === 'lay') return `${mode === 'meld' ? 'Lay' : 'Form'} ${top.rem} more melds for +${top.reward} Mission!`;
        if (top.event === 'add') return `${mode === 'meld' ? `Add ${top.rem} cards to melds` : `Make ${top.rem} pure sequences`} for +${top.reward} Mission!`;
        if (top.event === 'swap') return `${mode === 'meld' ? 'Swap a joker' : 'Win with a Joker/Bounty'} for +${top.reward} Mission!`;
    }

    return `${xpLeft} XP to Level ${p.level + 1}!`;
}
