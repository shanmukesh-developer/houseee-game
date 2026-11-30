// Card-table sound kit for Rummy — modelled sounds instead of generic beeps.
// Cards are paper: slides and snaps are shaped, filtered noise; chips are short metallic
// partials; the turn bell is a soft struck tone. Everything is synthesized (no audio files),
// respects the Sound setting, and keeps the matching phone vibration.
import { fxSettings, vibrate, playSound } from '../../utils/audio';

const AC = window.AudioContext || window.webkitAudioContext;
let ctx = null, out = null, noiseBuf = null;
function audio() {
    if (!AC || !fxSettings.sound) return null;
    if (!ctx) {
        ctx = new AC();
        out = ctx.createGain();
        out.gain.value = 0.7;
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -16; comp.ratio.value = 3.5;
        out.connect(comp); comp.connect(ctx.destination);
        // 1 s of pink-ish noise, reused by every paper sound
        noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        const d = noiseBuf.getChannelData(0);
        let b0 = 0, b1 = 0, b2 = 0;
        for (let i = 0; i < d.length; i++) {
            const w = Math.random() * 2 - 1;
            b0 = 0.99765 * b0 + w * 0.099; b1 = 0.963 * b1 + w * 0.2965; b2 = 0.57 * b2 + w * 1.0526;
            d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2;
        }
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
}

// shaped noise through a band-pass whose centre moves (that movement is what reads as "slide")
function paper(c, { at = 0, dur = 0.12, f0 = 2400, f1 = 1200, q = 0.9, vol = 0.5, attack = 0.006 }) {
    const t = c.currentTime + at;
    const src = c.createBufferSource();
    src.buffer = noiseBuf;
    src.playbackRate.value = 0.9 + Math.random() * 0.2;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass'; bp.Q.value = q;
    bp.frequency.setValueAtTime(f0, t);
    bp.frequency.exponentialRampToValueAtTime(Math.max(60, f1), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(bp); bp.connect(g); g.connect(out);
    src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.02);
}
function thump(c, { at = 0, freq = 150, dur = 0.07, vol = 0.35 }) {
    const t = c.currentTime + at;
    const o = c.createOscillator(), g = c.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(freq * 0.55, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(out);
    o.start(t); o.stop(t + dur + 0.02);
}
function ping(c, { at = 0, freq, dur = 0.25, vol = 0.18, type = 'sine' }) {
    const t = c.currentTime + at;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(out);
    o.start(t); o.stop(t + dur + 0.02);
}

const SOUNDS = {
    // pick a card off the deck / pile: quick rising slide
    draw: (c) => { paper(c, { dur: 0.14, f0: 900, f1: 2600, vol: 0.45 }); },
    pop: (c) => { paper(c, { dur: 0.12, f0: 1000, f1: 2400, vol: 0.32 }); },
    // throw a card on the pile: slide in, then a crisp snap with a little body
    place: (c) => { paper(c, { dur: 0.09, f0: 2600, f1: 1300, vol: 0.38 }); paper(c, { at: 0.07, dur: 0.035, f0: 4200, f1: 3000, q: 1.4, vol: 0.55, attack: 0.002 }); thump(c, { at: 0.07, freq: 170, vol: 0.22 }); },
    // re-arranging the hand: short soft slide
    move: (c) => { paper(c, { dur: 0.07, f0: 1800, f1: 1400, vol: 0.22 }); },
    // auto-arrange / group: a mini riffle (cards tapping into place)
    mark: (c) => { for (let i = 0; i < 5; i++) paper(c, { at: i * 0.028, dur: 0.03, f0: 3200 - i * 150, f1: 2400, q: 1.6, vol: 0.28, attack: 0.002 }); },
    // selecting a card: a light finger tick on the card face
    tap: (c) => { paper(c, { dur: 0.025, f0: 3800, f1: 3200, q: 2, vol: 0.2, attack: 0.002 }); },
    // the deal: a riffle that runs for a moment
    deal: (c) => { for (let i = 0; i < 16; i++) paper(c, { at: i * 0.045 + Math.random() * 0.01, dur: 0.035, f0: 3000 + Math.random() * 600, f1: 2000, q: 1.5, vol: 0.3, attack: 0.002 }); },
    // chips: two clicks of stacked ceramic chips with a short metallic ring
    coin: (c) => { [0, 0.06].forEach((at, k) => { paper(c, { at, dur: 0.02, f0: 5200, f1: 4200, q: 3, vol: 0.4, attack: 0.001 }); ping(c, { at, freq: 2850 + k * 340, dur: 0.12, vol: 0.08 }); ping(c, { at, freq: 4100 + k * 220, dur: 0.08, vol: 0.05 }); }); },
    // your turn: a soft struck bell (two partials)
    turn: (c) => { ping(c, { freq: 880, dur: 0.6, vol: 0.12, type: 'triangle' }); ping(c, { freq: 1320, dur: 0.4, vol: 0.05 }); },
    // timer tick in the last seconds: a dry wooden click
    tick: (c) => { ping(c, { freq: 1900, dur: 0.035, vol: 0.12, type: 'square' }); thump(c, { freq: 420, dur: 0.03, vol: 0.08 }); },
    // not allowed: a muted double knock
    error: (c) => { thump(c, { freq: 200, vol: 0.28 }); thump(c, { at: 0.09, freq: 170, vol: 0.22 }); },
    // valid meld / good moment: warm rising arpeggio
    combo: (c) => { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => ping(c, { at: i * 0.055, freq: f, dur: 0.35, vol: 0.12, type: 'triangle' })); },
};
const HAPTIC = { draw: 'light', pop: 'light', place: 'medium', move: 'light', mark: 'light', tap: 'light', deal: 'light', coin: 'medium', turn: 'medium', tick: 'light', error: 'error', combo: 'success' };

// Drop-in replacement for playSound inside the Rummy tables.
export function rsfx(type, { haptic = true } = {}) {
    // win / lose keep the shared sounds: they also feed the reward system
    if (type === 'win' || type === 'lose' || !SOUNDS[type]) { playSound(type, { haptic, shakeScreen: false }); return; }
    const c = audio();
    if (c) { try { SOUNDS[type](c); } catch { /* audio blocked */ } }
    if (haptic) vibrate(HAPTIC[type] || 'light');
}
