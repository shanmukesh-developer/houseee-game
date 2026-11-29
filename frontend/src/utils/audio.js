// Game feel: synthesized sounds + phone vibration + screen shake.
// No audio files needed. Every sound also fires a matching haptic.
import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';

const AC = window.AudioContext || window.webkitAudioContext;
let ctx = null;
let master = null;
const audio = () => {
    if (!AC) return null;
    if (!ctx) {
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = 0.55;
        // gentle compressor so stacked sounds stay punchy, never clip
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -14;
        comp.ratio.value = 4;
        master.connect(comp);
        comp.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
};

const prefs = (() => {
    try { return JSON.parse(localStorage.getItem('sv_fx') || '{}'); } catch { return {}; }
})();
export const fxSettings = {
    get sound() { return prefs.sound !== false; },
    get vibration() { return prefs.vibration !== false; },
    get shake() { return prefs.shake !== false; },
    set(key, value) {
        prefs[key] = value;
        try { localStorage.setItem('sv_fx', JSON.stringify(prefs)); } catch { /* ignore */ }
    },
};

// ── building blocks ─────────────────────────────────────────────
function tone({ type = 'sine', from, to = from, dur = 0.12, vol = 0.3, delay = 0, attack = 0.005 }) {
    const c = audio(); if (!c) return;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    if (to !== from) o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + dur + 0.02);
}

function noise({ dur = 0.2, vol = 0.3, delay = 0, filter = 1200, q = 0.8, sweepTo }) {
    const c = audio(); if (!c) return;
    const t = c.currentTime + delay;
    const len = Math.floor(c.sampleRate * dur);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource();
    src.buffer = buf;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(filter, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t); src.stop(t + dur);
}

const arp = (notes, step, opts) => notes.forEach((n, i) => tone({ from: n, dur: step * 1.8, delay: i * step, ...opts }));

// ── sound library ───────────────────────────────────────────────
const SOUNDS = {
    tap: () => tone({ type: 'triangle', from: 880, to: 660, dur: 0.05, vol: 0.12 }),
    pop: () => tone({ type: 'sine', from: 500, to: 1100, dur: 0.09, vol: 0.28 }),
    draw: () => { tone({ type: 'sine', from: 600, to: 1200, dur: 0.1, vol: 0.3 }); tone({ type: 'sine', from: 1800, dur: 0.08, vol: 0.08, delay: 0.06 }); },
    mark: () => { tone({ type: 'triangle', from: 700, to: 1050, dur: 0.07, vol: 0.25 }); tone({ type: 'sine', from: 2100, dur: 0.05, vol: 0.06, delay: 0.03 }); },
    place: () => { tone({ type: 'sine', from: 220, to: 140, dur: 0.09, vol: 0.4 }); noise({ dur: 0.05, vol: 0.12, filter: 3000 }); },
    dice: () => { for (let i = 0; i < 6; i++) noise({ dur: 0.04, vol: 0.22, filter: 1800 + i * 300, q: 3, delay: i * 0.055 }); tone({ type: 'triangle', from: 300, to: 180, dur: 0.08, vol: 0.2, delay: 0.34 }); },
    move: () => tone({ type: 'square', from: 420, to: 520, dur: 0.05, vol: 0.08 }),
    step: () => tone({ type: 'triangle', from: 520, to: 600, dur: 0.04, vol: 0.1 }),
    ladder: () => arp([523, 659, 784, 1047, 1319], 0.06, { type: 'triangle', vol: 0.18 }),
    snake: () => { tone({ type: 'sawtooth', from: 700, to: 120, dur: 0.55, vol: 0.14 }); noise({ dur: 0.45, vol: 0.08, filter: 4000, sweepTo: 600 }); },
    cut: () => { tone({ type: 'square', from: 900, to: 200, dur: 0.18, vol: 0.18 }); noise({ dur: 0.12, vol: 0.2, filter: 2500 }); },
    clear: () => { arp([659, 784, 988, 1319], 0.045, { type: 'triangle', vol: 0.2 }); noise({ dur: 0.3, vol: 0.08, filter: 6000, sweepTo: 9000 }); },
    combo: () => { arp([523, 659, 784, 1047, 1319, 1568], 0.04, { type: 'square', vol: 0.1 }); noise({ dur: 0.5, vol: 0.1, filter: 7000 }); },
    coin: () => { tone({ type: 'square', from: 988, dur: 0.07, vol: 0.12 }); tone({ type: 'square', from: 1319, dur: 0.22, vol: 0.12, delay: 0.07 }); },
    shoot: () => { noise({ dur: 0.08, vol: 0.25, filter: 1800, sweepTo: 400 }); tone({ type: 'square', from: 900, to: 300, dur: 0.07, vol: 0.08 }); },
    hit: () => { tone({ type: 'sine', from: 180, to: 60, dur: 0.15, vol: 0.45 }); noise({ dur: 0.08, vol: 0.2, filter: 900 }); },
    explode: () => { noise({ dur: 0.7, vol: 0.5, filter: 700, sweepTo: 80, q: 0.5 }); tone({ type: 'sine', from: 120, to: 35, dur: 0.6, vol: 0.55 }); },
    boost: () => tone({ type: 'sawtooth', from: 200, to: 800, dur: 0.25, vol: 0.1 }),
    tick: () => tone({ type: 'sine', from: 1500, dur: 0.03, vol: 0.12 }),
    turn: () => { tone({ type: 'sine', from: 660, dur: 0.1, vol: 0.2 }); tone({ type: 'sine', from: 990, dur: 0.16, vol: 0.2, delay: 0.1 }); },
    join: () => arp([392, 523, 659], 0.07, { type: 'triangle', vol: 0.2 }),
    win: () => {
        arp([523, 659, 784, 1047], 0.09, { type: 'square', vol: 0.12 });
        arp([1047, 1319, 1568, 2093], 0.09, { type: 'triangle', vol: 0.12, delay: 0.38 });
        noise({ dur: 1.0, vol: 0.07, filter: 8000, delay: 0.38 });
    },
    lose: () => arp([392, 349, 311, 262], 0.14, { type: 'triangle', vol: 0.18 }),
    error: () => { tone({ type: 'sawtooth', from: 160, to: 120, dur: 0.22, vol: 0.2 }); tone({ type: 'sawtooth', from: 150, to: 110, dur: 0.22, vol: 0.2, delay: 0.12 }); },
};

// ── haptics ─────────────────────────────────────────────────────
const native = Capacitor.isNativePlatform();
const HAPTIC = {
    tap: 'light', pop: 'light', mark: 'light', move: 'light', step: 'light', tick: 'light', place: 'medium',
    draw: 'medium', dice: 'medium', turn: 'medium', join: 'medium', coin: 'medium', shoot: 'light', boost: 'medium',
    hit: 'heavy', cut: 'heavy', clear: 'success', combo: 'success', ladder: 'success', snake: 'warning',
    explode: 'heavy', win: 'success', lose: 'warning', error: 'error',
};
const WEB_PATTERN = { light: 8, medium: 18, heavy: 35, success: [20, 40, 30, 40, 60], warning: [40, 60, 40], error: [70, 50, 70] };

export function vibrate(kind = 'light') {
    if (!fxSettings.vibration) return;
    try {
        if (native) {
            if (kind === 'light') Haptics.impact({ style: ImpactStyle.Light });
            else if (kind === 'medium') Haptics.impact({ style: ImpactStyle.Medium });
            else if (kind === 'heavy') Haptics.impact({ style: ImpactStyle.Heavy });
            else Haptics.notification({ type: kind === 'success' ? NotificationType.Success : kind === 'warning' ? NotificationType.Warning : NotificationType.Error });
        } else if (navigator.vibrate && (navigator.userActivation?.hasBeenActive ?? true)) {
            navigator.vibrate(WEB_PATTERN[kind] || 10);
        }
    } catch { /* device without vibration */ }
}

// ── screen shake (trauma model) ─────────────────────────────────
// Hits ADD trauma (0..1) that decays in real time; offset = trauma² × smooth summed sines,
// so light hits barely move and big ones punch, never a random per-frame buzz.
const TRAUMA = { soft: 0.28, medium: 0.48, hard: 0.78 };
let trauma = 0, shakeRaf = 0, shakeT = 0, lastT = 0;
function shakeFrame(now) {
    const el = document.getElementById('root');
    const dt = Math.min(0.05, (now - lastT) / 1000);
    lastT = now;
    trauma = Math.max(0, trauma - 1.9 * dt);
    shakeT += dt * 30;
    const k = trauma * trauma;
    if (el) {
        // shake runs on its own GPU layer only while shaking (no full-page repaint per frame)
        if (k > 0.0005 && el.style.willChange !== 'transform') el.style.willChange = 'transform';
        if (k > 0.0005) el.style.transform = `translate3d(${(11 * k * Math.sin(shakeT * 1.7)).toFixed(2)}px, ${(8 * k * Math.sin(shakeT * 2.3)).toFixed(2)}px, 0) rotate(${(0.6 * k * Math.sin(shakeT * 1.1)).toFixed(3)}deg)`;
        else el.style.transform = '';
    }
    if (trauma > 0) shakeRaf = requestAnimationFrame(shakeFrame);
    else { shakeRaf = 0; if (el) { el.style.transform = ''; el.style.willChange = ''; } }
}
export function shake(strength = 'medium') {
    if (prefs.shake === false) return;
    trauma = Math.min(1, trauma + (TRAUMA[strength] || 0.4));
    if (!shakeRaf) { lastT = performance.now(); shakeRaf = requestAnimationFrame(shakeFrame); }
}

const SHAKE = { explode: 'hard', hit: 'soft', cut: 'medium', combo: 'medium', win: 'medium', snake: 'soft', error: 'soft' };

// ── public API ──────────────────────────────────────────────────
// playSound('dice') → sound + vibration (+ shake for big moments)
export const playSound = (type, { haptic = true, shakeScreen = true } = {}) => {
    const fn = SOUNDS[type];
    if (!fn) return;
    if (fxSettings.sound) { try { fn(); } catch { /* audio blocked */ } }
    if (haptic) vibrate(HAPTIC[type] || 'light');
    if (shakeScreen && SHAKE[type]) shake(SHAKE[type]);
    // end-of-game sounds feed SV Pulse rewards (utils/rewards.js)
    if (type === 'win' || type === 'lose') { try { window.dispatchEvent(new CustomEvent('sv:end-sound', { detail: type })); } catch { /* old webview */ } }
};

// Every button press in the whole app gets a soft click + light buzz.
let tapInstalled = false;
export function installTapFeedback() {
    if (tapInstalled) return;
    tapInstalled = true;
    document.addEventListener('pointerdown', (e) => {
        const btn = e.target.closest?.('button, [role="button"], a');
        if (!btn || btn.disabled || btn.dataset.fx === 'off') return;
        playSound('tap', { shakeScreen: false });
    }, { passive: true, capture: true });
}
