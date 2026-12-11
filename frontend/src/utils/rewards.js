// ── SV Pulse: one XP + level journey across every game (free, local, no purchases) ──
// Every finished game reports here (directly, or through the win/lose sound).
// Rewards: base XP, hot-streak flame multiplier, first-game-of-the-day spark, random lucky drop.
import { recordOutcome } from './difficulty';
import { settleGame, paysPlayFee, PLAY_FEE, WIN_PAY } from './wallet';

const KEY = 'sv_pulse';

export const TIERS = [
    { min: 1, name: 'Rookie', from: '#94a3b8', to: '#475569' },
    { min: 5, name: 'Rising', from: '#34d399', to: '#059669' },
    { min: 10, name: 'Pro', from: '#38bdf8', to: '#2563eb' },
    { min: 18, name: 'Elite', from: '#a78bfa', to: '#7c3aed' },
    { min: 28, name: 'Legend', from: '#fbbf24', to: '#ea580c' },
    { min: 40, name: 'Mythic', from: '#f472b6', to: '#db2777' },
];
export const tierFor = (level) => [...TIERS].reverse().find(t => level >= t.min) || TIERS[0];

// XP needed to go from level n to n+1 grows gently
const stepFor = (n) => 120 + (n - 1) * 45;
export function levelInfo(xp) {
    let level = 1, rest = xp;
    while (rest >= stepFor(level)) { rest -= stepFor(level); level += 1; }
    return { level, into: rest, need: stepFor(level), pct: rest / stepFor(level), tier: tierFor(level) };
}

const today = () => new Date().toISOString().slice(0, 10);
const dayDiff = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);

export function loadPulse() {
    try {
        const p = JSON.parse(localStorage.getItem(KEY) || 'null');
        if (p && typeof p.xp === 'number') return p;
    } catch { /* ignore */ }
    return { xp: 0, games: 0, wins: 0, streak: 0, bestStreak: 0, lastDay: null, dayStreak: 0, lastSparkDay: null };
}
const savePulse = (p) => { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* ignore */ } };

export const GAME_NAMES = {
    '/room': 'Tambola', '/truthdare': 'Truth or Dare', '/ludo': 'Ludo', '/snakesladders': 'Snakes & Ladders', '/tictactoe': 'Tic Tac Toe', '/sos': 'SOS',
    '/blockblast': 'Block Burst', '/bubbleshooter': 'Bubble Shooter', '/sweetmatch': 'Sweet Match', '/rummy': 'Rummy', '/moodu': 'Moodu Mukkalu',
    '/snake': 'Snake', '/bricksmash': 'Brick Smash', '/blockdrop': 'Block Drop', '/paddleduel': 'Paddle Duel',
    '/stardefender': 'Star Defender', '/tile2048': '2048', '/dropball': 'Drop Ball', '/laneracer': 'Lane Racer', '/spaceraid': 'Space Raid',
    '/territorywar': 'Territory War', '/agargame': 'Blob Arena', '/battleroyale': 'Battle Royale', '/bombergrid': 'Bomber Grid',
    '/coredefense': 'Core Defense', '/cararena': 'Car Arena',
    '/glowmaze': 'Glow Maze',
    '/pinball': 'Pinball Blitz',
    '/skyhopper': 'Sky Hopper',
    '/pixelrun': 'Pixel Run',
    '/minesweep': 'Mine Sweep',
    '/sudoku': 'Sudoku',
    '/memoryflip': 'Memory Flip',
    '/colorpour': 'Color Pour',
    '/ringsplash': 'Ring Splash',
};
const gameName = (path) => GAME_NAMES[path] || 'Game';

let lastReport = { path: '', at: 0 };
const hasPlayer = () => { try { return !!JSON.parse(localStorage.getItem('houseee_user') || 'null')?.id; } catch { return false; } };

/** result: 'win' | 'lose' | 'draw' | 'best' (new personal best in a solo game) */
export function reportGame(result = 'lose', { path = window.location.pathname, bonus = 0 } = {}) {
    const now = Date.now();
    if (lastReport.path === path && now - lastReport.at < 6000) return null; // one reward per finished game
    lastReport = { path, at: now };

    const p = loadPulse();
    const before = levelInfo(p.xp);
    const won = result === 'win' || result === 'best';
    const parts = [];
    const base = result === 'win' ? 60 : result === 'best' ? 50 : result === 'draw' ? 30 : 20;
    parts.push({ label: result === 'win' ? 'Victory' : result === 'best' ? 'New best!' : result === 'draw' ? 'Draw' : 'Played', xp: base });
    if (bonus) parts.push({ label: 'Performance', xp: bonus });

    // hot streak: wins in a row across any game
    p.streak = won ? p.streak + 1 : 0;
    p.bestStreak = Math.max(p.bestStreak || 0, p.streak);
    const flame = p.streak >= 5 ? 2 : p.streak >= 3 ? 1.5 : p.streak >= 2 ? 1.25 : 1;

    // daily spark: first game of the day, bigger with a day streak
    const d = today();
    let spark = 0;
    if (p.lastSparkDay !== d) {
        p.dayStreak = p.lastDay && dayDiff(p.lastDay, d) === 1 ? (p.dayStreak || 0) + 1 : 1;
        spark = 40 + Math.min(6, p.dayStreak - 1) * 20;
        p.lastSparkDay = d;
        parts.push({ label: `Daily spark · day ${p.dayStreak}`, xp: spark });
    }
    p.lastDay = d;

    let gain = parts.reduce((a, x) => a + x.xp, 0);
    if (flame > 1) { const extra = Math.round(gain * (flame - 1)); parts.push({ label: `Hot streak ×${flame}`, xp: extra }); gain += extra; }

    // lucky drop: 1 in 6 games doubles everything
    const lucky = Math.random() < 1 / 6;
    if (lucky) { parts.push({ label: 'Lucky drop ×2', xp: gain }); gain *= 2; }

    recordOutcome(path, result);
    p.xp += gain;
    p.games += 1;
    if (won) p.wins += 1;
    savePulse(p);
    const after = levelInfo(p.xp);
    const detail = { game: gameName(path), result, gain, parts, before, after, levelUp: after.level > before.level, streak: p.streak, flame, lucky, dayStreak: p.dayStreak };
    // single coin wallet: every finished round costs 10, a win / finished level pays +50 (server decides)
    if (hasPlayer() && paysPlayFee(path)) {
        detail.coins = (won ? WIN_PAY : 0) - PLAY_FEE;
        settleGame(path, detail.game, result);
    }
    window.dispatchEvent(new CustomEvent('sv:reward', { detail }));
    return detail;
}

// games that only play a win/lose sound still get rewarded
export function installRewardListener() {
    if (window.__svPulse) return;
    window.__svPulse = true;
    window.addEventListener('sv:end-sound', (e) => {
        const path = window.location.pathname;
        if (!GAME_NAMES[path]) return;
        setTimeout(() => reportGame(e.detail === 'win' ? 'win' : 'lose', { path }), 0);
    });
}
