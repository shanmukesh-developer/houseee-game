// ── Rush kit: shared "dopamine" feedback every game can use ──────────────
// All effects are DOM/CSS overlays (transform + opacity only) so they stay smooth on phones.
//   comboSound(n)         rising-pitch chime, higher with every combo step
//   burst(x, y, opts)     particle burst at screen coords (coins, sparks, confetti)
//   popText(text, opts)   big springy centre text ("NICE!", "×4 COMBO", "SO CLOSE!")
//   flyCoins(from, to, n) coins arc from a point into a counter (e.g. score/coin chip)
//   hitStop(ms)           brief freeze for big impacts (games pass their own loop flag)
//   nearMiss(x, y)        "SO CLOSE!" cue for almost-wins
import { vibrate, shake } from './audio';
import { fxSettings } from './audio';

let ctx = null;
const audio = () => {
    if (!fxSettings.sound) return null;
    try {
        if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
        if (ctx.state === 'suspended') ctx.resume();
        return ctx;
    } catch { return null; }
};

// pentatonic ladder so stacked combos always sound musical
const LADDER = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28];
export function comboSound(n = 1, { base = 523.25, vol = 0.16 } = {}) {
    const c = audio(); if (!c) return;
    const step = LADDER[Math.min(LADDER.length - 1, Math.max(0, n - 1))];
    const f = base * Math.pow(2, step / 12);
    const t = c.currentTime;
    [[f, 0], [f * 2, 0.045], [f * 1.5, 0.09]].forEach(([freq, d], i) => {
        const o = c.createOscillator(), g = c.createGain();
        o.type = i === 0 ? 'triangle' : 'sine';
        o.frequency.setValueAtTime(freq, t + d);
        g.gain.setValueAtTime(0.0001, t + d);
        g.gain.exponentialRampToValueAtTime(vol / (i + 1), t + d + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.28);
        o.connect(g); g.connect(c.destination);
        o.start(t + d); o.stop(t + d + 0.3);
    });
    vibrate(n >= 4 ? 'medium' : 'light');
    if (n >= 6) shake('soft');
}

// ── overlay layer ──
let layer = null;
function getLayer() {
    if (layer && document.body.contains(layer)) return layer;
    layer = document.createElement('div');
    layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:350;overflow:hidden;contain:strict';
    document.body.appendChild(layer);
    if (!document.getElementById('rush-css')) {
        const st = document.createElement('style');
        st.id = 'rush-css';
        st.textContent = `
@keyframes rush-p{0%{transform:translate(0,0) rotate(0) scale(1);opacity:1}100%{transform:translate(var(--dx),var(--dy)) rotate(var(--r)) scale(.3);opacity:0}}
@keyframes rush-t{0%{transform:translate(-50%,-50%) scale(.3) rotate(-8deg);opacity:0}18%{transform:translate(-50%,-50%) scale(1.18) rotate(-3deg);opacity:1}32%{transform:translate(-50%,-50%) scale(1) rotate(-3deg)}80%{opacity:1}100%{transform:translate(-50%,-90%) scale(1) rotate(-3deg);opacity:0}}
@keyframes rush-c{0%{transform:translate(0,0) scale(1);opacity:1}100%{transform:translate(var(--dx),var(--dy)) scale(.55);opacity:.9}}
@keyframes rush-ring{0%{transform:translate(-50%,-50%) scale(.25);opacity:.9}100%{transform:translate(-50%,-50%) scale(var(--s,3.2));opacity:0}}
.rush-txt{position:absolute;font-family:Outfit,sans-serif;font-weight:900;font-style:italic;white-space:nowrap;letter-spacing:.01em;
  -webkit-text-stroke:2px rgba(40,10,60,.75);paint-order:stroke fill;text-shadow:0 5px 0 rgba(0,0,0,.35);animation:rush-t var(--d,1.1s) cubic-bezier(.2,1.2,.4,1) forwards}`;
        document.head.appendChild(st);
    }
    return layer;
}
const kill = (el, ms) => setTimeout(() => el.remove(), ms);

export function burst(x, y, { count = 18, colors = ['#fde047', '#f472b6', '#38bdf8', '#a78bfa', '#4ade80'], spread = 110, size = 8, shape = 'mix' } = {}) {
    const L = getLayer();
    const n = Math.min(count, 40);
    for (let i = 0; i < n; i++) {
        const p = document.createElement('span');
        const a = Math.random() * Math.PI * 2, d = spread * (0.4 + Math.random() * 0.8);
        const s = size * (0.6 + Math.random() * 0.8);
        const round = shape === 'dot' || (shape === 'mix' && i % 3 === 0);
        p.style.cssText = `position:absolute;left:${x - s / 2}px;top:${y - s / 2}px;width:${s}px;height:${round ? s : s * 0.55}px;border-radius:${round ? '50%' : '2px'};
background:${colors[i % colors.length]};box-shadow:inset 0 1px 0 rgba(255,255,255,.6);--dx:${Math.cos(a) * d}px;--dy:${Math.sin(a) * d + 40}px;--r:${(Math.random() - 0.5) * 720}deg;
animation:rush-p ${0.55 + Math.random() * 0.35}s cubic-bezier(.15,.7,.35,1) forwards;will-change:transform,opacity`;
        L.appendChild(p);
        kill(p, 1000);
    }
}

const TONES = {
    gold: 'linear-gradient(180deg,#fff,#fde68a 45%,#f59e0b)',
    pink: 'linear-gradient(180deg,#fff,#fbcfe8 45%,#ec4899)',
    cyan: 'linear-gradient(180deg,#fff,#a5f3fc 45%,#06b6d4)',
    green: 'linear-gradient(180deg,#fff,#bbf7d0 45%,#22c55e)',
    red: 'linear-gradient(180deg,#fff,#fecaca 45%,#ef4444)',
};
export function popText(text, { x = window.innerWidth / 2, y = window.innerHeight * 0.42, size = 46, tone = 'gold', duration = 1.1 } = {}) {
    const L = getLayer();
    // never cut off at the screen edge: shrink long text to fit, then keep it fully on screen
    const vw = window.innerWidth;
    const estW = (s) => String(text).length * s * 0.6 + 12; // bold italic Outfit ≈ 0.6em per char (+stroke)
    const maxW = vw - 24;
    if (estW(size) > maxW) size = Math.max(14, Math.floor((maxW - 12) / (String(text).length * 0.6)));
    const half = Math.min(estW(size), maxW) / 2;
    x = Math.min(vw - 12 - half, Math.max(12 + half, x));
    y = Math.min(window.innerHeight - size, Math.max(size, y));
    const el = document.createElement('div');
    el.className = 'rush-txt';
    el.textContent = text;
    el.style.cssText += `left:${x}px;top:${y}px;font-size:${size}px;background:${TONES[tone] || tone};-webkit-background-clip:text;background-clip:text;color:transparent;--d:${duration}s`;
    L.appendChild(el);
    kill(el, duration * 1000 + 50);
}

// coins arc from a point into a target element/point (e.g. the score chip)
export function flyCoins(from, to, n = 8) {
    const L = getLayer();
    const target = to instanceof Element ? (() => { const r = to.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })() : to;
    for (let i = 0; i < Math.min(n, 16); i++) {
        const c = document.createElement('span');
        const jx = (Math.random() - 0.5) * 40, jy = (Math.random() - 0.5) * 30;
        c.style.cssText = `position:absolute;left:${from.x + jx - 9}px;top:${from.y + jy - 9}px;width:18px;height:18px;border-radius:50%;
background:radial-gradient(circle at 35% 30%,#fff7c2,#facc15 45%,#b45309);box-shadow:0 0 6px rgba(250,204,21,.7);
--dx:${target.x - from.x - jx}px;--dy:${target.y - from.y - jy}px;animation:rush-c .6s cubic-bezier(.5,-0.3,.6,1) ${i * 0.04}s forwards;will-change:transform`;
        L.appendChild(c);
        kill(c, 700 + i * 40);
    }
    setTimeout(() => comboSound(3, { base: 783.99, vol: 0.1 }), 560);
}

export function ringBurst(x, y, { color = '#fde047', size = 56, scale = 3.4, duration = 0.6 } = {}) {
    const L = getLayer();
    const r = document.createElement('span');
    r.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:${size}px;height:${size}px;border-radius:50%;border:3px solid ${color};--s:${scale};animation:rush-ring ${duration}s cubic-bezier(.16,1,.3,1) forwards;will-change:transform,opacity`;
    L.appendChild(r);
    kill(r, duration * 1000 + 60);
}

export function nearMiss(x, y) {
    popText('SO CLOSE!', { x, y, size: 30, tone: 'cyan', duration: 0.9 });
    vibrate('light');
}

// ask a game loop to freeze for a moment: `if (hitStopUntil > now) skip update`
export let hitStopUntil = 0;
export function hitStop(ms = 80) { hitStopUntil = performance.now() + ms; }

// pick praise that escalates with streak length
const PRAISE = ['Nice!', 'Great!', 'Awesome!', 'Amazing!', 'Unstoppable!', 'LEGENDARY!'];
export const praise = (n) => PRAISE[Math.min(PRAISE.length - 1, Math.max(0, n - 1))];
