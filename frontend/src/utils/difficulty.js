// ── Adaptive difficulty: opponents get a little smarter as you grow ──
// skill 0..1 = 35% from your SV Pulse level + 65% from your recent record in that game.
// Wins nudge the game's rating up, losses ease it down, so it stays challenging but never brutal.
import { loadPulse, levelInfo } from './rewards';

const KEY = 'sv_adapt';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };

export function recordOutcome(game, result) {
    const a = load();
    const cur = a[game] ?? 0.25;
    const next = result === 'win' || result === 'best' ? cur + 0.07 : result === 'draw' ? cur + 0.02 : cur - 0.05;
    a[game] = Math.max(0, Math.min(1, next));
    try { localStorage.setItem(KEY, JSON.stringify(a)); } catch { /* ignore */ }
}

export function adaptiveSkill(game = window.location.pathname) {
    const lv = levelInfo(loadPulse().xp).level;
    const fromLevel = Math.min(1, (lv - 1) / 30);
    const rating = load()[game] ?? 0.25;
    return Math.max(0, Math.min(1, 0.35 * fromLevel + 0.65 * rating));
}
