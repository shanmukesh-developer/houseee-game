// Ludo Carnival — game-specific sound, path and personality helpers.
import { fxSettings } from '../../utils/audio';
import { LUDO_CONFIG, SAFE_SPOTS, processLudoMove } from '../../utils/ludoEngine';

// ── tiny synth of our own (hop ticks climb in pitch, drum-roll for the dice) ──
let ac = null;
const audio = () => {
    if (!fxSettings.sound) return null;
    try {
        if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
        if (ac.state === 'suspended') ac.resume();
        return ac;
    } catch { return null; }
};
function tone(freq, { type = 'triangle', dur = 0.09, vol = 0.09, delay = 0, slide = 1 } = {}) {
    const c = audio(); if (!c) return;
    const t = c.currentTime + delay;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide !== 1) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(c.destination);
    o.start(t); o.stop(t + dur + 0.02);
}
// marimba-like hop: each hop of one move climbs a step of the major scale
const SCALE = [0, 2, 4, 5, 7, 9, 11, 12, 14];
export const hopTick = (i, last) => {
    const f = 392 * Math.pow(2, SCALE[Math.min(SCALE.length - 1, i)] / 12);
    tone(f, { dur: last ? 0.16 : 0.08, vol: last ? 0.12 : 0.07 });
    if (last) tone(f / 2, { type: 'sine', dur: 0.14, vol: 0.08 });
};
// dice rattle while tumbling (soft wooden clicks), then a thunk when it lands
export const diceRattle = (ms = 700) => {
    // clicks spread out towards the end so the dice audibly slows down
    const n = Math.max(4, Math.round(ms / 75));
    for (let i = 0; i < n; i++) {
        const k = i / n;
        tone(800 + Math.random() * 800, { type: 'square', dur: 0.022, vol: 0.022, delay: (ms / 1000) * k * k });
    }
};
export const diceLand = (six) => {
    tone(150, { type: 'sine', dur: 0.12, vol: 0.18, slide: 0.6 });
    if (six) [0, 4, 7, 12].forEach((s, i) => tone(523 * Math.pow(2, s / 12), { dur: 0.22, vol: 0.09, delay: 0.07 + i * 0.06 }));
};
export const whoosh = () => tone(700, { type: 'sawtooth', dur: 0.35, vol: 0.035, slide: 0.25 });
export const thud = () => { tone(110, { type: 'sine', dur: 0.22, vol: 0.25, slide: 0.5 }); tone(70, { type: 'square', dur: 0.08, vol: 0.06 }); };
export const sadTrombone = () => [0, -1, -2, -4].forEach((s, i) => tone(330 * Math.pow(2, s / 12), { type: 'sawtooth', dur: i === 3 ? 0.4 : 0.18, vol: 0.035, delay: i * 0.17 }));
export const sparkleTone = () => [0, 7, 12].forEach((s, i) => tone(1046 * Math.pow(2, s / 12), { type: 'sine', dur: 0.12, vol: 0.05, delay: i * 0.05 }));

// ── board geometry ──
export const NEXT = (color, p) => {
    const home = LUDO_CONFIG[color].homePath;
    if (p === -1) return 0;
    if (p >= 0 && p < 50) return p + 1;
    if (p === 50) return home;
    if (p >= home && p < home + 4) return p + 1;
    return 999;
};
// every cell a token passes through going from a → b (b included)
export function pathBetween(color, a, b) {
    if (a === -1) return [b];
    const out = [];
    let p = a;
    for (let i = 0; i < 8 && p !== b; i++) { p = NEXT(color, p); out.push(p); }
    return p === b ? out : [b];
}
export const globalOf = (color, rel) => (rel >= 0 && rel <= 50 ? (LUDO_CONFIG[color].start + rel) % 52 : null);
export const isSafeGlobal = (g) => g != null && SAFE_SPOTS.includes(g);
// steps a token still needs to reach the centre (base counts as 57)
export const stepsLeft = (color, p) => {
    if (p === 999) return 0;
    if (p === -1) return 57;
    if (p >= 0 && p <= 50) return 56 - p;
    return LUDO_CONFIG[color].homePath + 5 - p;
};

// legal moves for a player with the current dice (exact — uses the shared engine)
export function legalMoves(g, id, dice) {
    const out = [];
    if (!g?.tokens?.[id]) return out;
    for (let t = 0; t < 4; t++) {
        const sim = { players: g.players, colors: g.colors, tokens: JSON.parse(JSON.stringify(g.tokens)) };
        const before = sim.tokens[id][t];
        const r = processLudoMove(id, g.colors[id], t, dice, sim);
        if (r.success) out.push({ t, before, after: sim.tokens[id][t], capture: !!r.capturedUser });
    }
    return out;
}

// ── bot personalities (our own characters) ──
export const BOT_CAST = [
    {
        name: 'Tikku', avatar: '🦊', tone: '#fb923c',
        lines: {
            six: ['Sixer! Watch this 😏', 'Fox luck, baby!', 'Again? Hehe'],
            capture: ['Snip! Back home you go 🏠', 'Oops… did I do that? 😈', 'Too slow!'],
            captured: ['Hey! Not fair 😤', 'I’ll remember that…', 'Grr, my poor token'],
            home: ['One fox is home 🏁', 'Easy peasy'],
            nomove: ['Bah. Stuck.', 'Nothing to do…'],
            win: ['Fox wins! Again? 🦊👑'], lose: ['Fine… you got lucky 😒'],
            missed: ['Argh! ONE short 😤', 'So close… next time 😼'],
        },
    },
    {
        name: 'Bhalu', avatar: '🐻', tone: '#a16207',
        lines: {
            six: ['SIX! Bear power 💪', 'Hmm, a six. Good.'],
            capture: ['BEAR HUG! 🐻', 'Sorry, friend. Not sorry.'],
            captured: ['Ouch… my paw', 'Hmph. Rude.'],
            home: ['Honey… I mean home 🍯'],
            nomove: ['Zzz… no moves'],
            win: ['Big bear, big win 🐻🏆'], lose: ['Good game, small one 🤝'],
            missed: ['Hmph. One step short.'],
        },
    },
    {
        name: 'Mithu', avatar: '🦜', tone: '#22c55e',
        lines: {
            six: ['Six six six! Squawk!', 'Lucky feathers 🪶'],
            capture: ['Peck peck! Gone! 🦜', 'Squawk! Gotcha!'],
            captured: ['Squaaawk?! 😱', 'My feathers!'],
            home: ['Flew home! 🏁'],
            nomove: ['Squawk… pass'],
            win: ['Mithu wins! Mithu wins! 🎉'], lose: ['Mithu sad… rematch?'],
            missed: ['Missed! Missed! Squawk!'],
        },
    },
];
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
