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
// shared noise for the physical sounds (dice on wood, token taps, whoosh)
let noiseBuf = null;
function noise(c, { at = 0, dur = 0.03, f = 2500, q = 1.2, vol = 0.2, type = 'bandpass', f1 = f }) {
    if (!noiseBuf) {
        noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const t = c.currentTime + at;
    const src = c.createBufferSource(); src.buffer = noiseBuf;
    const flt = c.createBiquadFilter(); flt.type = type; flt.Q.value = q;
    flt.frequency.setValueAtTime(f, t); if (f1 !== f) flt.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(flt); flt.connect(g); g.connect(c.destination);
    src.start(t, Math.random() * 0.8); src.stop(t + dur + 0.02);
}
// token hop: a pitched wooden "tok" on the board; each hop of a move climbs the scale
const SCALE = [0, 2, 4, 5, 7, 9, 11, 12, 14];
export const hopTick = (i, last) => {
    const c = audio(); if (!c) return;
    const f = 392 * Math.pow(2, SCALE[Math.min(SCALE.length - 1, i)] / 12);
    noise(c, { dur: last ? 0.09 : 0.05, f: f * 2, q: 14, vol: last ? 0.5 : 0.32 });   // woody resonance at the note
    noise(c, { dur: 0.012, f: 3500, q: 1, vol: last ? 0.16 : 0.1 });                 // contact click
    if (last) tone(f / 2, { type: 'sine', dur: 0.12, vol: 0.06 });
};
// dice: clicks of a cube tumbling across wood that spread out as it slows, then a solid land
export const diceRattle = (ms = 700) => {
    const c = audio(); if (!c) return;
    const n = Math.max(5, Math.round(ms / 70));
    for (let i = 0; i < n; i++) {
        const k = i / n, at = (ms / 1000) * k * k;
        noise(c, { at, dur: 0.018, f: 2200 + Math.random() * 1600, q: 2.5, vol: 0.18 + Math.random() * 0.1 });
        noise(c, { at, dur: 0.035, f: 820 + Math.random() * 160, q: 9, vol: 0.12 });
    }
};
export const diceLand = (six) => {
    const c = audio(); if (!c) return;
    noise(c, { dur: 0.05, f: 900, q: 6, vol: 0.4 });
    noise(c, { dur: 0.015, f: 3000, q: 1, vol: 0.2 });
    noise(c, { at: 0.07, dur: 0.02, f: 1800, q: 3, vol: 0.12 });   // tiny settle bounce
    tone(150, { type: 'sine', dur: 0.1, vol: 0.12, slide: 0.6 });
    if (six) [0, 4, 7, 12].forEach((s2, i) => tone(523 * Math.pow(2, s2 / 12), { dur: 0.22, vol: 0.08, delay: 0.09 + i * 0.06 }));
};
// leaving base: an airy rising swish (filtered noise, not a buzzy saw)
export const whoosh = () => { const c = audio(); if (c) noise(c, { dur: 0.32, f: 500, f1: 3200, q: 0.8, vol: 0.22 }); };
// capture: a token knocked off the board — hard wooden knock with body
export const thud = () => {
    const c = audio(); if (!c) return;
    noise(c, { dur: 0.08, f: 420, q: 4, vol: 0.55 });
    noise(c, { dur: 0.02, f: 2600, q: 1, vol: 0.25 });
    tone(110, { type: 'sine', dur: 0.2, vol: 0.22, slide: 0.5 });
};
export const sadTrombone = () => [0, -1, -2, -4].forEach((s2, i) => tone(330 * Math.pow(2, s2 / 12), { type: 'triangle', dur: i === 3 ? 0.42 : 0.18, vol: 0.07, delay: i * 0.17, slide: i === 3 ? 0.94 : 1 }));
export const sparkleTone = () => [0, 7, 12].forEach((s2, i) => tone(1046 * Math.pow(2, s2 / 12), { type: 'sine', dur: 0.14, vol: 0.05, delay: i * 0.05 }));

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
        name: 'Tikku', avatar: 'a3', tone: '#fb923c', // cheeky
        lines: {
            six: ['Sixer! Watch this', 'Told you I’m lucky', 'Again? Hehe'],
            capture: ['Snip! Back home you go', 'Oops… did I do that?', 'Too slow!'],
            captured: ['Hey! Not fair', 'I’ll remember that…', 'My poor token!'],
            home: ['One home already', 'Easy peasy'],
            nomove: ['Bah. Stuck.', 'Nothing to do…'],
            win: ['Tikku wins! Again?'], lose: ['Fine… you got lucky'],
            missed: ['Argh! ONE short', 'So close… next time'],
        },
    },
    {
        name: 'Bhalu', avatar: 'a4', tone: '#a16207', // grumpy uncle
        lines: {
            six: ['A six. As expected.', 'Hmm. Good.'],
            capture: ['Back you go, beta.', 'Sorry. Not sorry.'],
            captured: ['Arre! Who taught you that?', 'Hmph. Rude.'],
            home: ['Slow and steady — home.'],
            nomove: ['Hmph… no moves'],
            win: ['Experience wins, beta.'], lose: ['Good game. Don’t get used to it.'],
            missed: ['Hmph. One step short.'],
        },
    },
    {
        name: 'Mithu', avatar: 'a12', tone: '#22c55e', // chatty
        lines: {
            six: ['Six six six!!', 'Lucky lucky!'],
            capture: ['Gotcha! Bye bye!', 'Haha, sorry not sorry!'],
            captured: ['Nooo! Why me?!', 'Rude! Very rude!'],
            home: ['Made it home!'],
            nomove: ['Ugh… pass'],
            win: ['Mithu wins! Mithu wins!'], lose: ['Rematch? Pleeease?'],
            missed: ['Missed! By ONE!'],
        },
    },
];
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
