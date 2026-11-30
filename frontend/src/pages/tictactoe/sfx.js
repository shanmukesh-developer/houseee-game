// Tic Tac Toe sound kit — modelled, not generic beeps.
// The board is a glowing glass slab, so marks sound like a marker drawn on glass:
// X = two quick strokes, O = one round swirl. Each stroke rings a soft glass note that
// climbs a pentatonic scale move by move, so a game builds up like a little tune.
// Win / lose still use the shared sounds (they feed the reward system).
import { fxSettings, vibrate, playSound } from '../../utils/audio';

const AC = window.AudioContext || window.webkitAudioContext;
let ctx = null, out = null, noiseBuf = null;
function audio() {
    if (!AC || !fxSettings.sound) return null;
    if (!ctx) {
        ctx = new AC();
        out = ctx.createGain();
        out.gain.value = 0.75;
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -14; comp.ratio.value = 3;
        out.connect(comp); comp.connect(ctx.destination);
        noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
}

// filtered-noise stroke whose filter glides f → f1 (the "marker on glass" squeak/swish)
function stroke(c, { at = 0, dur = 0.12, f = 1800, f1 = 3200, q = 3, vol = 0.18 }) {
    const t = c.currentTime + at;
    const src = c.createBufferSource(); src.buffer = noiseBuf;
    const flt = c.createBiquadFilter(); flt.type = 'bandpass'; flt.Q.value = q;
    flt.frequency.setValueAtTime(f, t); flt.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.18);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(flt); flt.connect(g); g.connect(out);
    src.start(t, Math.random() * 0.7); src.stop(t + dur + 0.02);
}
// struck glass: a sine with two inharmonic partials and a fast-then-slow decay
function glass(c, freq, { at = 0, dur = 0.5, vol = 0.12 } = {}) {
    const t = c.currentTime + at;
    [[1, 1], [2.76, 0.32], [5.4, 0.12]].forEach(([m, a]) => {
        const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = freq * m;
        const g = c.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(vol * a, t + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur / m ** 0.5);
        o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.05);
    });
}

const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19];
// bigger boards (SOS) wrap round the scale instead of getting stuck on the top note
const note = (base, i) => base * Math.pow(2, PENTA[i % PENTA.length] / 12);

const SOUNDS = {
    // X: two crossing strokes, the second a touch higher
    X: (c, n) => {
        stroke(c, { dur: 0.11, f: 1500, f1: 3400, vol: 0.16 });
        stroke(c, { at: 0.12, dur: 0.11, f: 1800, f1: 3900, vol: 0.16 });
        glass(c, note(660, n), { at: 0.13, dur: 0.45, vol: 0.1 });
    },
    // O: one round swirl — filter rises then falls as the pen comes round
    O: (c, n) => {
        stroke(c, { dur: 0.17, f: 1200, f1: 3000, q: 2.5, vol: 0.15 });
        stroke(c, { at: 0.16, dur: 0.15, f: 3000, f1: 1400, q: 2.5, vol: 0.12 });
        glass(c, note(554, n), { at: 0.2, dur: 0.45, vol: 0.1 });
    },
    // SOS letters: S is a curvy back-and-forth stroke, O a round swirl
    S: (c, n) => {
        stroke(c, { dur: 0.08, f: 2600, f1: 1500, vol: 0.14 });
        stroke(c, { at: 0.07, dur: 0.09, f: 1500, f1: 3200, vol: 0.15 });
        stroke(c, { at: 0.15, dur: 0.08, f: 3200, f1: 1800, vol: 0.12 });
        glass(c, note(698, n), { at: 0.16, dur: 0.4, vol: 0.09 });
    },
    // SOS spelled: a sparkling chime that climbs with each chained SOS (n = chain length)
    score: (c, n) => {
        const up = Math.pow(2, Math.min(12, n * 2) / 12);
        [0, 4, 7, 12, 16].forEach((s, i) => glass(c, 659 * up * Math.pow(2, s / 12), { at: 0.05 + i * 0.05, dur: 0.7, vol: 0.075 }));
        stroke(c, { dur: 0.3, f: 900, f1: 6000, q: 1.2, vol: 0.12 });
    },
    // your turn: a single quiet glass ping
    turn: (c) => glass(c, 1320, { dur: 0.35, vol: 0.05 }),
    // winning line: a long bright swoosh along the row, then a glass chord rings out
    line: (c) => {
        stroke(c, { dur: 0.42, f: 700, f1: 5200, q: 1.4, vol: 0.2 });
        [0, 4, 7, 12].forEach((s, i) => glass(c, 784 * Math.pow(2, s / 12), { at: 0.28 + i * 0.07, dur: 0.9, vol: 0.09 }));
    },
    // draw: two soft notes that settle, no "fail" feeling
    draw: (c) => { glass(c, 587, { dur: 0.6, vol: 0.09 }); glass(c, 523, { at: 0.18, dur: 0.8, vol: 0.09 }); },
    // star square taken: a little sparkle on top of the mark
    star: (c) => [0, 7, 12, 19].forEach((s, i) => glass(c, 1047 * Math.pow(2, s / 12), { at: 0.1 + i * 0.045, dur: 0.35, vol: 0.05 })),
};
const HAPTIC = { X: 'light', O: 'light', S: 'light', score: 'medium', turn: null, line: 'success', draw: 'light', star: 'medium' };

// tsfx('X', moveNumber) / tsfx('line') / tsfx('win')
export function tsfx(type, n = 0, { haptic = true } = {}) {
    if (type === 'win' || type === 'lose') { playSound(type, { haptic, shakeScreen: false }); return; }
    const c = audio();
    if (c && SOUNDS[type]) { try { SOUNDS[type](c, n); } catch { /* audio blocked */ } }
    if (haptic && HAPTIC[type]) vibrate(HAPTIC[type]);
}
