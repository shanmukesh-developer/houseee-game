import { useState, useEffect, useRef, useCallback, memo } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Pause, Play, RotateCcw, House, Crown, HelpCircle, Star, Lock, Eye, ChevronRight, Map as MapIcon } from 'lucide-react';
import { playSound } from '../utils/audio';
import { reportGame } from '../utils/rewards';

// ── Memory Flip: find the pairs; 12 levels from 3×4 to 5×6 ──
// Twist: GLIMPSE. Every 3 matches in a row earns a Glimpse (hold up to 2): tap the eye to flash
// every hidden card face-up for a moment. Free to use, no move cost.
const PROG_KEY = 'sv_memoryflip_progress';
const SEEN_KEY = 'sv_seen_memoryflip';
const GLIMPSE_FOR = 3;
const GLIMPSE_MAX = 2;
const GLIMPSE_MS = 950;
const MISS_MS = 720;

// cols × rows, theme
const LEVELS = [
    { cols: 3, rows: 4, theme: 'fruit' }, { cols: 3, rows: 4, theme: 'animal' }, { cols: 4, rows: 4, theme: 'space' },
    { cols: 4, rows: 4, theme: 'mix' }, { cols: 4, rows: 5, theme: 'fruit' }, { cols: 4, rows: 5, theme: 'animal' },
    { cols: 4, rows: 6, theme: 'mix' }, { cols: 4, rows: 6, theme: 'space' }, { cols: 5, rows: 6, theme: 'mix' },
    { cols: 5, rows: 6, theme: 'mix' }, { cols: 5, rows: 6, theme: 'mix' }, { cols: 5, rows: 6, theme: 'mix' },
];
// endless: after the 12 hand-tuned levels, keep cycling comfy sizes (never bigger than 5×6)
const LATE_SIZES = [[4, 5], [4, 6], [5, 6], [4, 6], [5, 6]];
const LATE_THEMES = ['fruit', 'animal', 'space', 'mix'];
const levelAt = (lv) => LEVELS[lv - 1] || (() => { const k = lv - LEVELS.length - 1; const [cols, rows] = LATE_SIZES[k % LATE_SIZES.length]; return { cols, rows, theme: LATE_THEMES[k % LATE_THEMES.length] }; })();
const THEME_BG = {
    fruit: 'linear-gradient(180deg,#fff7e6,#ffe1b8)',
    animal: 'linear-gradient(180deg,#f0fff4,#c9f2d9)',
    space: 'linear-gradient(180deg,#eef0ff,#cfd5ff)',
};

// ── original sticker-style card art (viewBox 0 0 64 64) ─────────
const HI = (x, y, rx, ry, o = 0.4) => <ellipse cx={x} cy={y} rx={rx} ry={ry} fill="#fff" opacity={o} />;
const ART = {
    apple: { t: 'fruit', el: <><path d="M32 18c-6-5-20-4-20 13 0 13 9 23 15 23 3 0 3-1 5-1s2 1 5 1c6 0 15-10 15-23 0-17-14-18-20-13z" fill="#ef3b45" /><path d="M44 22c4 4 5 11 3 18" stroke="#b81f2c" strokeWidth="3" fill="none" strokeLinecap="round" opacity=".6" /><path d="M32 18c0-5 1-8 3-10" stroke="#6b3b1f" strokeWidth="3" strokeLinecap="round" /><path d="M35 13c4-5 10-5 12-3-3 5-8 6-12 3z" fill="#47b84f" />{HI(22, 27, 5, 7)}</> },
    cherry: { t: 'fruit', el: <><path d="M22 40c4-12 10-24 18-30M42 42c-1-12-1-22-2-32" stroke="#4f7f24" strokeWidth="2.6" fill="none" strokeLinecap="round" /><path d="M40 10c6-4 13-2 15 1-6 4-11 3-15-1z" fill="#5cc35e" /><circle cx="21" cy="45" r="11" fill="#d91f3c" /><circle cx="43" cy="46" r="11" fill="#e83350" />{HI(17, 41, 3.5, 4.5)}{HI(39, 42, 3.5, 4.5)}</> },
    lemon: { t: 'fruit', el: <><g transform="rotate(-25 32 34)"><ellipse cx="32" cy="34" rx="22" ry="16" fill="#ffd52e" /><path d="M8 34l-4 0M56 34l4 0" stroke="#f2b705" strokeWidth="6" strokeLinecap="round" /><ellipse cx="34" cy="38" rx="18" ry="9" fill="#f2b705" opacity=".45" />{HI(26, 27, 9, 4.5)}</g><path d="M36 15c3-6 9-7 12-5-3 6-8 7-12 5z" fill="#4fb64f" /></> },
    melon: { t: 'fruit', el: <><path d="M6 24h52a26 26 0 0 1-52 0z" fill="#2f9e44" /><path d="M10 24h44a22 22 0 0 1-44 0z" fill="#e9fbd9" /><path d="M13 24h38a19 19 0 0 1-38 0z" fill="#ff4d6d" /><g fill="#2b1b1b">{[[22, 31], [32, 35], [42, 31], [27, 38], [37, 38]].map(([x, y]) => <ellipse key={x + y} cx={x} cy={y} rx="1.6" ry="2.4" />)}</g>{HI(22, 27, 6, 1.8, 0.35)}</> },
    grapes: { t: 'fruit', el: <><path d="M32 14c0-4 2-7 4-8" stroke="#6b3b1f" strokeWidth="3" strokeLinecap="round" /><path d="M34 12c6-5 13-3 15 0-6 5-11 4-15 0z" fill="#56b85a" />{[[24, 22], [34, 21], [44, 23], [29, 31], [39, 31], [24, 40], [34, 40], [44, 39], [29, 49], [39, 48], [34, 57]].map(([x, y]) => <g key={x * 100 + y}><circle cx={x} cy={y} r="6.6" fill="#8b46d6" /><circle cx={x} cy={y} r="6.6" fill="none" stroke="#5f2a9e" strokeWidth="1" />{HI(x - 2, y - 2.4, 2, 1.4, 0.55)}</g>)}</> },
    berry: { t: 'fruit', el: <><path d="M32 58C18 50 10 38 12 28c2-8 10-11 20-8 10-3 18 0 20 8 2 10-6 22-20 30z" fill="#f2384f" /><g fill="#ffe08a">{[[22, 30], [32, 28], [42, 30], [26, 39], [38, 39], [32, 47], [20, 37], [44, 37]].map(([x, y]) => <ellipse key={x * 100 + y} cx={x} cy={y} rx="1.3" ry="2" />)}</g><path d="M20 20l6 4 6-8 6 8 6-4-3 7H23z" fill="#3fae49" />{HI(20, 31, 3, 5, 0.35)}</> },
    cat: { t: 'animal', el: <><path d="M12 30 10 8l16 10zM52 30l2-22-16 10z" fill="#ff9f43" /><path d="M14 26 13 13l9 7zM50 26l1-13-9 7z" fill="#ffd2a8" /><ellipse cx="32" cy="37" rx="22" ry="19" fill="#ffad5a" /><path d="M24 23c2 3 2 6 0 8M32 21v9M40 23c-2 3-2 6 0 8" stroke="#e0782a" strokeWidth="2.4" strokeLinecap="round" fill="none" /><ellipse cx="24" cy="38" rx="3.2" ry="4.2" fill="#2b2b3a" /><ellipse cx="40" cy="38" rx="3.2" ry="4.2" fill="#2b2b3a" /><circle cx="25" cy="36.6" r="1.1" fill="#fff" /><circle cx="41" cy="36.6" r="1.1" fill="#fff" /><path d="M30 45h4l-2 2.4z" fill="#e85a7a" /><path d="M32 47.5c-1 2-4 3-6 1.5M32 47.5c1 2 4 3 6 1.5" stroke="#7a4a2a" strokeWidth="1.6" fill="none" strokeLinecap="round" /></> },
    fox: { t: 'animal', el: <><path d="M10 12l14 12-8 8zM54 12 40 24l8 8z" fill="#f06a22" /><path d="M32 56 8 26c8-6 16-8 24-8s16 2 24 8z" fill="#ff7b2e" /><path d="M32 56 14 34c6 2 12 4 18 4s12-2 18-4z" fill="#fff4e6" /><circle cx="24" cy="31" r="3" fill="#2b1d17" /><circle cx="40" cy="31" r="3" fill="#2b1d17" /><circle cx="25" cy="30" r="1" fill="#fff" /><circle cx="41" cy="30" r="1" fill="#fff" /><ellipse cx="32" cy="52" rx="3.4" ry="2.6" fill="#2b1d17" />{HI(22, 22, 5, 2.4, 0.3)}</> },
    frog: { t: 'animal', el: <><ellipse cx="32" cy="40" rx="24" ry="17" fill="#4cc65a" /><circle cx="20" cy="22" r="10" fill="#4cc65a" /><circle cx="44" cy="22" r="10" fill="#4cc65a" /><circle cx="20" cy="22" r="6" fill="#fff" /><circle cx="44" cy="22" r="6" fill="#fff" /><circle cx="21" cy="23" r="3.4" fill="#1f2a22" /><circle cx="45" cy="23" r="3.4" fill="#1f2a22" /><path d="M18 42c6 6 22 6 28 0" stroke="#1f6b2a" strokeWidth="2.6" fill="none" strokeLinecap="round" /><circle cx="16" cy="38" r="3" fill="#ff9aa8" opacity=".7" /><circle cx="48" cy="38" r="3" fill="#ff9aa8" opacity=".7" />{HI(30, 30, 9, 3, 0.25)}</> },
    owl: { t: 'animal', el: <><path d="M14 14l8 8M50 14l-8 8" stroke="#7a4b2a" strokeWidth="5" strokeLinecap="round" /><ellipse cx="32" cy="38" rx="20" ry="21" fill="#9a6235" /><ellipse cx="32" cy="45" rx="12" ry="12" fill="#e8c79a" /><circle cx="24" cy="30" r="8" fill="#fff" /><circle cx="40" cy="30" r="8" fill="#fff" /><circle cx="24" cy="30" r="4" fill="#2b2016" /><circle cx="40" cy="30" r="4" fill="#2b2016" /><circle cx="25.3" cy="28.6" r="1.3" fill="#fff" /><circle cx="41.3" cy="28.6" r="1.3" fill="#fff" /><path d="M29 37h6l-3 5z" fill="#f5a623" /><path d="M26 47l3 2 3-2 3 2 3-2" stroke="#b98a5a" strokeWidth="1.6" fill="none" /></> },
    fish: { t: 'animal', el: <><path d="M48 32l12-12v24z" fill="#ff8a3d" /><ellipse cx="30" cy="32" rx="22" ry="15" fill="#2fa8ff" /><path d="M24 18c4 4 4 24 0 28" stroke="#1d7fd1" strokeWidth="2.4" fill="none" /><path d="M26 17c6-6 14-6 18 0z" fill="#ff8a3d" /><circle cx="16" cy="29" r="4.4" fill="#fff" /><circle cx="15" cy="29" r="2.3" fill="#152238" /><path d="M9 37c2 1 4 1 6 0" stroke="#152238" strokeWidth="1.8" fill="none" strokeLinecap="round" />{HI(30, 24, 9, 3, 0.35)}<circle cx="54" cy="12" r="2.4" fill="#9fdcff" /><circle cx="58" cy="6" r="1.6" fill="#9fdcff" /></> },
    bunny: { t: 'animal', el: <><ellipse cx="23" cy="17" rx="6" ry="15" fill="#f4f1fa" /><ellipse cx="41" cy="17" rx="6" ry="15" fill="#f4f1fa" /><ellipse cx="23" cy="18" rx="2.8" ry="10" fill="#ffb3c6" /><ellipse cx="41" cy="18" rx="2.8" ry="10" fill="#ffb3c6" /><ellipse cx="32" cy="42" rx="19" ry="17" fill="#f4f1fa" /><circle cx="25" cy="40" r="2.8" fill="#2b2240" /><circle cx="39" cy="40" r="2.8" fill="#2b2240" /><ellipse cx="32" cy="47" rx="2.6" ry="2" fill="#ff7a9c" /><circle cx="20" cy="47" r="3" fill="#ffb3c6" opacity=".7" /><circle cx="44" cy="47" r="3" fill="#ffb3c6" opacity=".7" /><path d="M32 49v3" stroke="#a08ab8" strokeWidth="1.6" /></> },
    rocket: { t: 'space', el: <><path d="M26 46c-2 6-1 11 6 15 7-4 8-9 6-15z" fill="#ffb02e" /><path d="M28 46c-1 4 0 7 4 10 4-3 5-6 4-10z" fill="#fff1a8" /><path d="M20 36l-6 12 12-4zM44 36l6 12-12-4z" fill="#ef4565" /><path d="M32 4c10 8 14 22 10 42H22C18 26 22 12 32 4z" fill="#f2f4fb" /><path d="M32 4c4 3 7 7 9 12H23c2-5 5-9 9-12z" fill="#ef4565" /><circle cx="32" cy="27" r="6" fill="#3a8dde" stroke="#9aa6c4" strokeWidth="2.4" />{HI(30, 25, 2.2, 1.6, 0.7)}<path d="M37 12c3 6 4 18 2 30" stroke="#c9cfe0" strokeWidth="2.4" fill="none" /></> },
    planet: { t: 'space', el: <><circle cx="32" cy="32" r="17" fill="#9b6bff" /><path d="M17 26c8 2 22 2 30 0M16 34c10 2 22 2 32 0" stroke="#7b47e0" strokeWidth="3" fill="none" /><ellipse cx="32" cy="34" rx="29" ry="8" fill="none" stroke="#ffc93c" strokeWidth="3.4" transform="rotate(-16 32 34)" /><path d="M15 30a17 17 0 0 1 34 0" fill="none" stroke="#9b6bff" strokeWidth="0" />{HI(25, 23, 6, 3.6, 0.35)}<circle cx="54" cy="12" r="2" fill="#ffe27a" /><circle cx="9" cy="52" r="1.6" fill="#ffe27a" /></> },
    moon: { t: 'space', el: <><path d="M40 8a25 25 0 1 0 16 38A21 21 0 0 1 40 8z" fill="#ffd84d" /><circle cx="26" cy="26" r="4" fill="#f2b705" opacity=".7" /><circle cx="22" cy="42" r="5.5" fill="#f2b705" opacity=".6" /><circle cx="35" cy="50" r="3" fill="#f2b705" opacity=".6" />{HI(18, 22, 4, 7, 0.4)}<path d="M50 18l1.6 3.4L55 23l-3.4 1.6L50 28l-1.6-3.4L45 23l3.4-1.6z" fill="#fff6c7" /></> },
    star: { t: 'space', el: <><path d="M32 5l8.2 17.4 19 2.3-14 13.1 3.6 18.8L32 47.3 15.2 56.6l3.6-18.8-14-13.1 19-2.3z" fill="#ffc93c" stroke="#f08c00" strokeWidth="2.4" strokeLinejoin="round" /><path d="M32 13l5 11 12 1.4" stroke="#fff3b0" strokeWidth="2.6" fill="none" strokeLinecap="round" /><circle cx="27" cy="36" r="2.4" fill="#5a3a00" /><circle cx="37" cy="36" r="2.4" fill="#5a3a00" /><path d="M28 42c2 2 6 2 8 0" stroke="#5a3a00" strokeWidth="2" fill="none" strokeLinecap="round" /></> },
    ufo: { t: 'space', el: <><path d="M22 46l-8 14h36l-8-14z" fill="#8ff7c8" opacity=".45" /><path d="M18 30a14 13 0 0 1 28 0z" fill="#9fe6ff" stroke="#5fb8d9" strokeWidth="2" />{HI(26, 23, 4, 3, 0.6)}<ellipse cx="32" cy="36" rx="27" ry="10" fill="#8a94b8" /><ellipse cx="32" cy="33" rx="27" ry="7" fill="#c7cde3" /><circle cx="16" cy="37" r="2.6" fill="#ffe14d" /><circle cx="32" cy="40" r="2.6" fill="#ff6b8a" /><circle cx="48" cy="37" r="2.6" fill="#7cf29b" /></> },
    comet: { t: 'space', el: <><path d="M40 26 8 8M42 32 6 26M38 38 12 46" stroke="#7cc8ff" strokeWidth="5" strokeLinecap="round" opacity=".55" /><path d="M40 26 16 12M42 32 16 28" stroke="#d6f0ff" strokeWidth="2.4" strokeLinecap="round" opacity=".8" /><circle cx="44" cy="34" r="13" fill="#4fb3ff" /><circle cx="44" cy="34" r="13" fill="none" stroke="#bfe6ff" strokeWidth="2" />{HI(40, 29, 4.5, 3, 0.6)}<circle cx="49" cy="39" r="2.2" fill="#2c82d9" /></> },
};
const KEYS = Object.keys(ART);
const byTheme = (t) => KEYS.filter((k) => t === 'mix' || ART[k].t === t);

function shuffle(a) {
    for (let k = a.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); const t = a[k]; a[k] = a[j]; a[j] = t; }
    return a;
}
function deal(lv) {
    const spec = levelAt(lv);
    const pairs = (spec.cols * spec.rows) / 2;
    let pool = shuffle(byTheme(spec.theme));
    if (pool.length < pairs) pool = [...pool, ...shuffle(KEYS.filter((k) => !pool.includes(k)))];
    const icons = pool.slice(0, pairs);
    return shuffle([...icons, ...icons]).map((icon, id) => ({ id, icon }));
}
const starGoals = (pairs) => [pairs + Math.ceil(pairs * 0.5), pairs * 2 + 1];
const starsFor = (moves, pairs) => { const [a, b] = starGoals(pairs); return moves <= a ? 3 : moves <= b ? 2 : 1; };

const readProg = () => {
    try { const p = JSON.parse(localStorage.getItem(PROG_KEY) || 'null'); if (p && p.unlocked) return { unlocked: p.unlocked, stars: p.stars || {}, best: p.best || {} }; } catch { /* ignore */ }
    return { unlocked: 1, stars: {}, best: {} };
};
const saveProg = (p) => { try { localStorage.setItem(PROG_KEY, JSON.stringify(p)); } catch { /* storage blocked */ } };
const seen = () => { try { return localStorage.getItem(SEEN_KEY) === '1'; } catch { return true; } };
const markSeen = () => { try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* storage blocked */ } };
const fmt = (ms) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const clockMs = (c) => c.acc + (c.running ? performance.now() - c.start : 0);
const clockRun = (c) => { if (!c.running) { c.start = performance.now(); c.running = true; } };
const clockStop = (c) => { if (c.running) { c.acc += performance.now() - c.start; c.running = false; } };

function ClockText({ getMs }) {
    const [s, setS] = useState(0);
    useEffect(() => {
        const tick = () => setS(Math.floor(getMs() / 1000));
        tick();
        const id = setInterval(tick, 250);
        return () => clearInterval(id);
    }, [getMs]);
    return <>{fmt(s * 1000)}</>;
}

// card back emblem (original lattice + leaf mark)
const BACK = (
    <svg viewBox="0 0 64 80" className="absolute inset-0 w-full h-full" preserveAspectRatio="none" aria-hidden>
        <defs>
            <pattern id="mf-lat" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <path d="M0 0h10" stroke="rgba(255,255,255,.10)" strokeWidth="2" />
            </pattern>
        </defs>
        <rect x="0" y="0" width="64" height="80" fill="url(#mf-lat)" />
        <rect x="5" y="5" width="54" height="70" rx="7" fill="none" stroke="rgba(220,255,236,.35)" strokeWidth="1.4" strokeDasharray="3 3" />
    </svg>
);
const EMBLEM = (
    <svg viewBox="0 0 40 40" className="w-[46%] h-[46%] relative" aria-hidden>
        <circle cx="20" cy="20" r="17" fill="rgba(4,47,34,.45)" stroke="rgba(220,255,236,.55)" strokeWidth="1.6" />
        <path d="M20 8c7 5 9 13 0 24-9-11-7-19 0-24z" fill="#b7f7d4" />
        <path d="M20 12v18" stroke="#0f766e" strokeWidth="1.6" strokeLinecap="round" />
        <ellipse cx="16.5" cy="14" rx="2.4" ry="1.4" fill="#fff" opacity=".7" />
    </svg>
);

const Card = memo(function Card({ card, open, matched, miss, w, h, delay, onFlip, peek }) {
    const theme = ART[card.icon].t;
    return (
        <div className="mf-deal" style={{ width: w, height: h, animationDelay: `${delay}ms` }}>
            <div data-fx="off" role="button" aria-label={open ? card.icon : 'Hidden card'} onPointerDown={() => onFlip(card.id)}
                className={`relative w-full h-full cursor-pointer ${miss ? 'mf-miss' : ''} ${matched ? 'mf-match' : ''}`} style={{ perspective: 700 }}>
                <div className="mf-inner absolute inset-0" style={{ transform: open || peek ? 'rotateY(180deg)' : 'rotateY(0deg)' }}>
                    <div className="mf-face absolute inset-0 rounded-[14px] overflow-hidden grid place-items-center"
                        style={{ background: 'linear-gradient(160deg,#4ee0a0 0%,#14a37a 45%,#0b6b55 100%)', boxShadow: 'inset 0 2px 0 rgba(255,255,255,.45), inset 0 -4px 0 rgba(0,0,0,.25), 0 6px 14px rgba(0,0,0,.35)' }}>
                        {BACK}
                        {EMBLEM}
                        <span className="absolute left-[10%] top-[5%] w-[60%] h-[22%] rounded-full" style={{ background: 'linear-gradient(180deg,rgba(255,255,255,.35),rgba(255,255,255,0))' }} />
                    </div>
                    <div className="mf-face mf-front absolute inset-0 rounded-[14px] overflow-hidden grid place-items-center"
                        style={{ background: THEME_BG[theme], boxShadow: matched ? 'inset 0 2px 0 rgba(255,255,255,.9), inset 0 -4px 0 rgba(0,0,0,.12), 0 0 0 2.5px #fcd34d, 0 0 18px rgba(252,211,77,.6)' : 'inset 0 2px 0 rgba(255,255,255,.9), inset 0 -4px 0 rgba(0,0,0,.12), 0 6px 14px rgba(0,0,0,.35)' }}>
                        <svg viewBox="0 0 64 64" className="w-[78%] h-[78%]" style={{ filter: 'drop-shadow(0 2px 1px rgba(0,0,0,.18))' }} aria-hidden>{ART[card.icon].el}</svg>
                    </div>
                </div>
            </div>
        </div>
    );
});

// sparks layer: its own rAF only while particles live
function makeSparks(cv) {
    const ctx = cv.getContext('2d');
    let parts = [], raf = 0, last = 0, dpr = 1;
    const frame = (t) => {
        const dt = last ? Math.min(0.05, (t - last) / 1000) : 0.016;
        last = t;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, cv.width, cv.height);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.globalCompositeOperation = 'lighter';
        for (let k = parts.length - 1; k >= 0; k--) {
            const p = parts[k];
            p.life -= dt;
            if (p.life <= 0) { parts.splice(k, 1); continue; }
            p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 380 * dt; p.vx *= Math.pow(0.97, dt * 60);
            ctx.globalAlpha = Math.min(1, (p.life / p.max) * 1.6);
            ctx.fillStyle = p.color;
            ctx.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
        }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
        if (parts.length) raf = requestAnimationFrame(frame);
        else { raf = 0; last = 0; }
    };
    return {
        resize(w, h) {
            dpr = Math.min(2, window.devicePixelRatio || 1);
            cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
            cv.style.width = `${w}px`; cv.style.height = `${h}px`;
        },
        burst(x, y, color, n, power = 1) {
            for (let k = 0; k < n; k++) {
                const a = Math.random() * Math.PI * 2, sp = (60 + Math.random() * 160) * power, life = 0.4 + Math.random() * 0.4;
                parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 90 * power, life, max: life, color: Array.isArray(color) ? color[k % color.length] : color, s: 2 + Math.random() * 3 });
            }
            if (parts.length > 300) parts.splice(0, parts.length - 300);
            if (!raf) raf = requestAnimationFrame(frame);
        },
        destroy() { cancelAnimationFrame(raf); parts = []; },
    };
}

const viewport = () => (typeof window === 'undefined' ? { w: 375, h: 812 } : { w: window.innerWidth, h: window.innerHeight });
const CTA = 'rounded-2xl font-display text-lg font-black text-[#04261b] bg-gradient-to-b from-[#b7f7d4] to-[#22c58b] shadow-[0_4px_0_#0b6b55] active:translate-y-[2px] active:shadow-[0_2px_0_#0b6b55] flex items-center justify-center gap-1.5';
const GHOST = 'min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl bg-white/10 border border-white/15 text-sm font-bold';

function Modal({ open, children, z = 80 }) {
    return (
        <AnimatePresence>
            {open && (
                <motion.div key="m" className="fixed inset-0 grid place-items-center px-6 bg-[#021410]/75" style={{ zIndex: z }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, pointerEvents: 'none' }}>
                    <motion.div initial={{ scale: 0.82, y: 22 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9, opacity: 0 }} transition={{ type: 'spring', stiffness: 280, damping: 19 }}
                        className="w-full max-w-[330px] rounded-[26px] p-[2px] shadow-2xl" style={{ background: 'linear-gradient(170deg,#b7f7d4,#0f766e 50%,#fcd34d)' }}>
                        <div className="relative overflow-hidden rounded-[24px] px-5 py-5 bg-[linear-gradient(180deg,rgba(10,70,56,.98),rgba(3,28,22,.98))]">
                            <div className="pointer-events-none absolute -top-20 left-1/2 h-44 w-72 -translate-x-1/2 rounded-full" style={{ background: 'radial-gradient(closest-side, rgba(110,231,183,0.25), transparent)' }} />
                            <div className="relative">{children}</div>
                        </div>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
}

export default function MemoryFlip() {
    const navigate = useNavigate();
    const [prog, setProg] = useState(readProg);
    const [phase, setPhase] = useState('map'); // map | playing | paused | done
    const [lv, setLv] = useState(1);
    const [cards, setCards] = useState([]);
    const [open, setOpen] = useState([]);
    const [matched, setMatched] = useState(() => new Set());
    const [miss, setMiss] = useState([]);
    const [moves, setMoves] = useState(0);
    const [score, setScore] = useState(0);
    const [combo, setCombo] = useState(0);
    const [glimpse, setGlimpse] = useState(0);
    const [peek, setPeek] = useState(false);
    const [pops, setPops] = useState([]);
    const [toast, setToast] = useState(null);
    const [dealId, setDealId] = useState(0);
    const [end, setEnd] = useState(null);
    const [howto, setHowto] = useState(() => !seen());
    const [vp, setVp] = useState(viewport);

    const st = useRef({ cards: [], open: [], matched: new Set(), moves: 0, score: 0, combo: 0, glimpse: 0, peek: false, lv: 1 });
    const phaseRef = useRef('map');
    const missTimer = useRef(0);
    const clock = useRef({ start: 0, acc: 0, running: false });
    const started = useRef(false);
    const reported = useRef(false);
    const sparkCv = useRef(null);
    const sparks = useRef(null);
    const timers = useRef([]);
    const uid = useRef(1);

    const go = useCallback((p) => { phaseRef.current = p; setPhase(p); }, []);
    // the board canvas mounts only in-game: (re)build the sparks layer whenever it appears
    const setCanvas = useCallback((el) => {
        sparkCv.current = el;
        sparks.current?.destroy();
        sparks.current = el ? makeSparks(el) : null;
    }, []);
    const later = useCallback((fn, ms) => { timers.current.push(setTimeout(fn, ms)); }, []);
    const getMs = useCallback(() => clockMs(clock.current), []);

    const spec = levelAt(lv);
    const pairs = (spec.cols * spec.rows) / 2;
    const gap = spec.cols >= 5 ? 7 : 9;
    const availW = Math.min(440, vp.w - 24);
    const availH = vp.h - 250;
    const cw = Math.floor(Math.min((availW - gap * (spec.cols - 1)) / spec.cols, (availH - gap * (spec.rows - 1)) / spec.rows / 1.24, 108));
    const ch = Math.round(cw * 1.24);
    const boardW = spec.cols * cw + (spec.cols - 1) * gap;
    const boardH = spec.rows * ch + (spec.rows - 1) * gap;

    useEffect(() => {
        const onResize = () => setVp(viewport());
        window.addEventListener('resize', onResize);
        const list = timers.current;
        return () => { window.removeEventListener('resize', onResize); sparks.current?.destroy(); list.forEach(clearTimeout); clearTimeout(missTimer.current); };
    }, []);
    useEffect(() => { sparks.current?.resize(boardW, boardH); }, [boardW, boardH, phase]);

    const sync = useCallback(() => {
        const s = st.current;
        setOpen([...s.open]); setMatched(new Set(s.matched)); setMoves(s.moves); setScore(s.score); setCombo(s.combo); setGlimpse(s.glimpse);
    }, []);

    const showToast = useCallback((text) => {
        uid.current += 1;
        const id = uid.current;
        setToast({ id, text });
        later(() => setToast((t) => (t && t.id === id ? null : t)), 1400);
    }, [later]);

    const startLevel = useCallback((n) => {
        timers.current.forEach(clearTimeout);
        timers.current = [];
        clearTimeout(missTimer.current);
        const cs = deal(n);
        st.current = { cards: cs, open: [], matched: new Set(), moves: 0, score: 0, combo: 0, glimpse: 0, peek: false, lv: n };
        clock.current = { start: 0, acc: 0, running: false };
        started.current = false;
        reported.current = false;
        setLv(n); setCards(cs); setMiss([]); setPeek(false); setPops([]); setEnd(null);
        setDealId((d) => d + 1);
        sync();
        go('playing');
        playSound('dice', { haptic: false });
    }, [go, sync]);

    const centerOf = useCallback((id) => {
        const s = st.current;
        const idx = s.cards.findIndex((c) => c.id === id);
        const L = levelAt(s.lv);
        const col = idx % L.cols, row = Math.floor(idx / L.cols);
        return [col * (cw + gap) + cw / 2, row * (ch + gap) + ch / 2];
    }, [cw, ch, gap]);

    const finish = useCallback(() => {
        const s = st.current;
        clockStop(clock.current);
        const ms = clockMs(clock.current);
        const L = levelAt(s.lv);
        const pr = (L.cols * L.rows) / 2;
        const timeBonus = Math.max(0, Math.round((pr * 6 - ms / 1000) * 8));
        const total = s.score + timeBonus;
        const stars = starsFor(s.moves, pr);
        const p = readProg();
        const prevBest = p.best[s.lv]?.score || 0;
        const newBest = total > prevBest;
        const np = {
            unlocked: Math.max(p.unlocked, s.lv + 1),
            stars: { ...p.stars, [s.lv]: Math.max(p.stars[s.lv] || 0, stars) },
            best: newBest ? { ...p.best, [s.lv]: { score: total, moves: s.moves, ms: Math.round(ms) } } : p.best,
        };
        saveProg(np);
        setProg(np);
        if (!reported.current) { reported.current = true; reportGame(newBest && prevBest ? 'best' : 'win', { bonus: stars * 8 + Math.min(20, s.lv * 2) }); }
        playSound('win');
        go('done');
        const colors = ['#b7f7d4', '#fcd34d', '#f9a8d4', '#93c5fd'];
        [[0.25, 0.3], [0.75, 0.3], [0.5, 0.65]].forEach(([fx, fy], k) => later(() => sparks.current?.burst(boardW * fx, boardH * fy, colors, 28, 1.4), k * 170));
        later(() => setEnd({ ms, moves: s.moves, score: total, timeBonus, stars, newBest: newBest && prevBest > 0, best: Math.max(prevBest, total), lv: s.lv }), 900);
    }, [go, later, boardW, boardH]);

    const flipBack = useCallback(() => {
        clearTimeout(missTimer.current);
        missTimer.current = 0;
        const s = st.current;
        if (s.open.length === 2) { s.open = []; setOpen([]); setMiss([]); }
    }, []);

    const flip = useCallback((id) => {
        if (phaseRef.current !== 'playing') return;
        const s = st.current;
        if (s.peek || s.matched.has(id) || s.open.includes(id)) return;
        if (s.open.length === 2) flipBack(); // tapping on while a miss shows: resolve at once
        if (!started.current) { started.current = true; clockRun(clock.current); }
        s.open = [...s.open, id];
        if (s.open.length === 1) { setOpen([...s.open]); playSound('step', { shakeScreen: false }); return; }
        s.moves += 1;
        const [a, b] = s.open;
        const ca = s.cards.find((c) => c.id === a), cb = s.cards.find((c) => c.id === b);
        if (ca.icon === cb.icon) {
            s.matched = new Set([...s.matched, a, b]);
            s.open = [];
            s.combo += 1;
            const gain = 100 + 50 * (s.combo - 1);
            s.score += gain;
            let earned = false;
            if (s.combo % GLIMPSE_FOR === 0 && s.glimpse < GLIMPSE_MAX) { s.glimpse += 1; earned = true; }
            sync();
            const [x1, y1] = centerOf(a), [x2, y2] = centerOf(b);
            sparks.current?.burst(x1, y1, ['#fcd34d', '#fff3c4'], 12, 0.9);
            sparks.current?.burst(x2, y2, ['#fcd34d', '#b7f7d4'], 12, 0.9);
            uid.current += 1;
            setPops((p) => [...p.slice(-4), { id: uid.current, x: x2, y: y2, text: s.combo > 1 ? `+${gain} ×${s.combo}` : `+${gain}` }]);
            if (earned) { playSound('combo', { shakeScreen: false }); showToast('Glimpse earned!'); } else playSound(s.combo > 1 ? 'clear' : 'pop', { shakeScreen: false });
            if (s.matched.size === s.cards.length) later(finish, 450);
        } else {
            s.combo = 0;
            sync();
            setMiss([a, b]);
            playSound('move', { shakeScreen: false });
            missTimer.current = setTimeout(flipBack, MISS_MS);
        }
    }, [flipBack, sync, centerOf, showToast, later, finish]);

    const triggerGlimpse = () => {
        const s = st.current;
        if (phaseRef.current !== 'playing' || s.peek) return;
        if (s.glimpse <= 0) { playSound('error', { shakeScreen: false }); showToast(`Match ${GLIMPSE_FOR} in a row to earn one`); return; }
        flipBack();
        s.glimpse -= 1;
        s.peek = true;
        setGlimpse(s.glimpse);
        setPeek(true);
        playSound('boost', { shakeScreen: false });
        later(() => { s.peek = false; setPeek(false); }, GLIMPSE_MS);
    };

    const pause = useCallback(() => { if (phaseRef.current !== 'playing') return; clockStop(clock.current); go('paused'); }, [go]);
    const resume = () => { if (phaseRef.current !== 'paused') return; if (started.current) clockRun(clock.current); go('playing'); };
    const toMap = () => { clockStop(clock.current); clearTimeout(missTimer.current); setEnd(null); go('map'); };

    useEffect(() => {
        const onVis = () => { if (document.hidden) pause(); };
        document.addEventListener('visibilitychange', onVis);
        return () => document.removeEventListener('visibilitychange', onVis);
    }, [pause]);

    const openHelp = () => { pause(); setHowto(true); };
    const playFromHelp = () => { markSeen(); setHowto(false); if (phaseRef.current === 'paused') resume(); };

    const goals = starGoals(pairs);
    const liveStars = starsFor(moves, pairs);
    const totalStars = Object.values(prog.stars).reduce((a, b) => a + b, 0);
    const inGame = phase !== 'map';

    return (
        <div className="fixed inset-0 flex flex-col text-white select-none overflow-hidden bg-[radial-gradient(ellipse_at_top,#0f6b55_0%,#073a30_50%,#02140f_100%)]">
            <style>{`
                .mf-orb{position:absolute;border-radius:9999px;will-change:transform;pointer-events:none;}
                @keyframes mf-d1{from{transform:translate3d(-6vw,-3vh,0) scale(1)}to{transform:translate3d(8vw,5vh,0) scale(1.12)}}
                @keyframes mf-d2{from{transform:translate3d(6vw,4vh,0) scale(1.08)}to{transform:translate3d(-7vw,-5vh,0) scale(.95)}}
                .mf-orb1{width:90vmax;height:90vmax;left:-45vmax;top:-40vmax;background:radial-gradient(closest-side,rgba(110,231,183,.18),transparent);animation:mf-d1 18s ease-in-out infinite alternate;}
                .mf-orb2{width:80vmax;height:80vmax;right:-45vmax;bottom:-40vmax;background:radial-gradient(closest-side,rgba(252,211,77,.10),transparent);animation:mf-d2 22s ease-in-out infinite alternate;}
                .mf-leaves{background-image:radial-gradient(rgba(183,247,212,.09) 1.2px,transparent 1.4px);background-size:26px 26px;}
                .mf-inner{transform-style:preserve-3d;transition:transform .44s cubic-bezier(.3,1.35,.5,1);will-change:transform;}
                .mf-face{backface-visibility:hidden;-webkit-backface-visibility:hidden;}
                .mf-front{transform:rotateY(180deg);}
                .mf-deal{animation:mf-deal .42s cubic-bezier(.2,1.3,.4,1) both;}
                @keyframes mf-deal{from{transform:translateY(40px) scale(.4) rotate(-8deg);opacity:0}to{transform:none;opacity:1}}
                .mf-miss{animation:mf-miss .42s ease-in-out .12s both;}
                @keyframes mf-miss{0%,100%{transform:translateX(0)}20%{transform:translateX(-5px) rotate(-2deg)}40%{transform:translateX(5px) rotate(2deg)}60%{transform:translateX(-3px)}80%{transform:translateX(3px)}}
                .mf-match{animation:mf-match .5s cubic-bezier(.2,1.5,.4,1) .2s both;}
                @keyframes mf-match{0%{transform:scale(1)}40%{transform:scale(1.12)}100%{transform:scale(1)}}
                @keyframes mf-ready{0%,100%{transform:scale(1)}50%{transform:scale(1.08)}}
                .mf-ready{animation:mf-ready 1s ease-in-out infinite;}
            `}</style>
            <div className="mf-orb mf-orb1" />
            <div className="mf-orb mf-orb2" />
            <div className="absolute inset-0 mf-leaves pointer-events-none" />

            <header className="relative z-10 flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2">
                <button onClick={() => (inGame ? toMap() : navigate('/'))} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Back"><ArrowLeft size={20} /></button>
                <div className="flex-1 text-center min-w-0">
                    <div className="font-display font-extrabold text-lg leading-tight tracking-wide">Memory Flip</div>
                    <div className="text-[11px] font-bold tracking-[0.22em] text-emerald-200/75">{inGame ? `LEVEL ${lv} · ${spec.cols}×${spec.rows}` : `${totalStars} STARS`}</div>
                </div>
                <button onClick={openHelp} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="How to play"><HelpCircle size={20} /></button>
                <button onClick={() => (phase === 'paused' ? resume() : pause())} disabled={phase !== 'playing' && phase !== 'paused'}
                    className="p-2.5 rounded-xl bg-white/10 border border-white/15 disabled:opacity-30" aria-label={phase === 'paused' ? 'Resume' : 'Pause'}>
                    {phase === 'paused' ? <Play size={20} /> : <Pause size={20} />}
                </button>
            </header>

            {/* level map */}
            {phase === 'map' && (
                <main className="relative z-10 flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 pb-[max(env(safe-area-inset-bottom),14px)]">
                    <div className="mx-auto max-w-[400px]">
                        <div className="mt-1 flex justify-center gap-2">
                            {['apple', 'fox', 'rocket', 'cherry', 'owl'].map((k, i) => (
                                <motion.div key={k} initial={{ y: 20, opacity: 0, rotate: -10 }} animate={{ y: 0, opacity: 1, rotate: (i - 2) * 5 }} transition={{ delay: i * 0.06, type: 'spring', stiffness: 300, damping: 16 }}
                                    className="w-12 h-[60px] rounded-xl grid place-items-center" style={{ background: THEME_BG[ART[k].t], boxShadow: 'inset 0 2px 0 rgba(255,255,255,.9), 0 6px 14px rgba(0,0,0,.35)' }}>
                                    <svg viewBox="0 0 64 64" className="w-[80%] h-[80%]" aria-hidden>{ART[k].el}</svg>
                                </motion.div>
                            ))}
                        </div>
                        <div className="mt-4 grid grid-cols-3 gap-2.5 max-h-[42vh] overflow-y-auto no-scrollbar">
                            {Array.from({ length: Math.ceil(Math.max(LEVELS.length, prog.unlocked + 5) / 3) * 3 }, (_, k) => levelAt(k + 1)).map((L, k) => {
                                const n = k + 1;
                                const locked = n > prog.unlocked;
                                const stars = prog.stars[n] || 0;
                                const cur = n === prog.unlocked;
                                return (
                                    <button key={n} disabled={locked} onClick={() => startLevel(n)}
                                        className={`relative min-h-[92px] rounded-2xl border flex flex-col items-center justify-center gap-1 disabled:opacity-45 ${cur ? 'bg-emerald-300/20 border-emerald-200/60 shadow-[0_0_18px_rgba(110,231,183,.35)]' : 'bg-white/[.07] border-white/10'}`}>
                                        {locked ? <Lock size={20} className="text-white/60" /> : <span className="font-display text-[26px] font-black leading-none">{n}</span>}
                                        <span className="text-[11px] font-bold text-white/55">{L.cols}×{L.rows}</span>
                                        <span className="flex gap-0.5">{[1, 2, 3].map((s) => <Star key={s} size={13} className={s <= stars ? 'fill-yellow-300 text-amber-500' : 'fill-black/25 text-white/30'} />)}</span>
                                    </button>
                                );
                            })}
                        </div>
                        <button onClick={() => startLevel(prog.unlocked)} className={`mt-4 w-full min-h-[52px] ${CTA}`}><Play size={18} fill="currentColor" /> Play level {prog.unlocked}</button>
                        <button onClick={() => navigate('/')} className={`mt-2 w-full ${GHOST}`}><House size={15} /> Home</button>
                    </div>
                </main>
            )}

            {inGame && (
                <main className="relative z-10 flex-1 min-h-0 flex flex-col items-center justify-center gap-3 px-3 pb-[max(env(safe-area-inset-bottom),10px)]">
                    {/* HUD */}
                    <div className="flex items-stretch gap-2 w-full max-w-[420px]">
                        <div className="flex-1 rounded-2xl bg-black/30 border border-white/10 px-3 py-1.5">
                            <div className="text-[10px] font-black tracking-[0.22em] text-white/45">MOVES</div>
                            <div className="flex items-baseline gap-1.5">
                                <span className="font-mono text-xl font-black tabular-nums text-emerald-50">{moves}</span>
                                <span className="flex">{[1, 2, 3].map((s) => <Star key={s} size={12} className={s <= liveStars ? 'fill-yellow-300 text-amber-500' : 'fill-black/30 text-white/30'} />)}</span>
                            </div>
                        </div>
                        <div className="flex-1 rounded-2xl bg-black/30 border border-white/10 px-3 py-1.5 text-center">
                            <div className="text-[10px] font-black tracking-[0.22em] text-white/45">SCORE</div>
                            <motion.div key={score} initial={{ scale: 1.15 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 18 }} className="font-mono text-xl font-black tabular-nums text-amber-100">{score}</motion.div>
                        </div>
                        <div className="flex-1 rounded-2xl bg-black/30 border border-white/10 px-3 py-1.5 text-right">
                            <div className="text-[10px] font-black tracking-[0.22em] text-white/45">TIME</div>
                            <div className="font-mono text-xl font-black tabular-nums text-emerald-50"><ClockText key={dealId} getMs={getMs} /></div>
                        </div>
                    </div>

                    {/* combo + glimpse */}
                    <div className="flex items-center gap-2 w-full max-w-[420px]">
                        <div className="flex-1 min-w-0 rounded-2xl bg-black/25 border border-white/10 px-3 py-2">
                            <div className="flex items-center justify-between text-[10px] font-black tracking-[0.18em] text-white/50">
                                <span>COMBO {combo > 1 ? `×${combo}` : ''}</span>
                                <span className="text-emerald-200/70">3★ ≤ {goals[0]} moves</span>
                            </div>
                            <div className="mt-1.5 flex gap-1">
                                {Array.from({ length: GLIMPSE_FOR }).map((_, i) => {
                                    const on = i < (combo % GLIMPSE_FOR === 0 && combo > 0 ? GLIMPSE_FOR : combo % GLIMPSE_FOR);
                                    return <span key={i} className="flex-1 h-[6px] rounded-full transition-[background-color,box-shadow] duration-200" style={{ background: on ? 'linear-gradient(90deg,#fde68a,#f59e0b)' : 'rgba(255,255,255,.1)', boxShadow: on ? '0 0 8px rgba(245,158,11,.6)' : 'none' }} />;
                                })}
                            </div>
                        </div>
                        <button onClick={triggerGlimpse} disabled={phase !== 'playing'}
                            className={`relative h-[50px] w-[66px] rounded-2xl border grid place-items-center disabled:opacity-35 ${peek ? 'bg-amber-300/30 border-amber-200/70' : 'bg-white/10 border-white/15'} ${glimpse > 0 && !peek ? 'mf-ready' : ''}`}
                            style={glimpse > 0 ? { boxShadow: '0 0 16px rgba(252,211,77,.45)' } : undefined} aria-label="Use glimpse">
                            <Eye size={22} className={glimpse > 0 ? 'text-amber-200' : 'text-white/70'} />
                            <span className="absolute -top-1.5 -right-1.5 min-w-5 h-5 px-1 grid place-items-center rounded-full bg-amber-300 text-[11px] font-black text-amber-950">{glimpse}</span>
                        </button>
                    </div>

                    {/* table */}
                    <div className="relative rounded-[22px] p-[10px]" style={{ background: 'linear-gradient(160deg,rgba(183,247,212,.18),rgba(4,47,34,.35))', boxShadow: '0 20px 44px rgba(0,0,0,.45), inset 0 1px 0 rgba(255,255,255,.18)' }}>
                        <div className="relative" style={{ width: boardW, height: boardH }}>
                            {phase !== 'paused' && (
                                <div key={dealId} className="grid" style={{ gridTemplateColumns: `repeat(${spec.cols}, ${cw}px)`, gap }}>
                                    {cards.map((c, k) => (
                                        <Card key={c.id} card={c} open={open.includes(c.id) || matched.has(c.id)} matched={matched.has(c.id)} miss={miss.includes(c.id)}
                                            peek={peek && !matched.has(c.id)} w={cw} h={ch} delay={k * 28} onFlip={flip} />
                                    ))}
                                </div>
                            )}
                            {phase === 'paused' && (
                                <div className="absolute inset-0 grid place-items-center">
                                    <div className="text-center">
                                        <div className="font-display text-2xl font-black">Paused</div>
                                        <button onClick={resume} className={`mt-4 w-48 mx-auto min-h-[48px] ${CTA}`}><Play size={18} fill="currentColor" /> Resume</button>
                                        <button onClick={() => startLevel(lv)} className={`mt-2 w-48 mx-auto ${GHOST}`}><RotateCcw size={15} /> Restart</button>
                                        <button onClick={toMap} className={`mt-2 w-48 mx-auto ${GHOST}`}><MapIcon size={15} /> Levels</button>
                                    </div>
                                </div>
                            )}
                            <canvas ref={setCanvas} className="absolute left-0 top-0 pointer-events-none" />
                            {pops.map((p) => (
                                <motion.div key={p.id} className="absolute left-0 top-0 pointer-events-none font-display font-black text-amber-100 whitespace-nowrap"
                                    style={{ textShadow: '0 0 12px rgba(252,211,77,.7), 0 2px 0 rgba(0,0,0,.45)', fontSize: 18 }}
                                    initial={{ x: p.x - 30, y: p.y - 12, opacity: 0, scale: 0.6 }}
                                    animate={{ y: p.y - 60, opacity: [0, 1, 1, 0], scale: [0.6, 1.15, 1, 1] }}
                                    transition={{ duration: 0.85, ease: 'easeOut' }}
                                    onAnimationComplete={() => setPops((arr) => arr.filter((q) => q.id !== p.id))}>
                                    {p.text}
                                </motion.div>
                            ))}
                        </div>
                        <AnimatePresence>
                            {toast && (
                                <motion.div key={toast.id} initial={{ opacity: 0, y: 8, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -8 }}
                                    className="absolute left-1/2 -translate-x-1/2 -top-3 z-20 whitespace-nowrap rounded-full px-3 py-1 text-[12px] font-black text-amber-950 bg-gradient-to-b from-yellow-100 to-amber-400 shadow-[0_6px_18px_rgba(252,211,77,.45)]">
                                    {toast.text}
                                </motion.div>
                            )}
                        </AnimatePresence>
                    </div>
                    <div className="text-[11px] font-semibold text-emerald-50/55 tracking-wide text-center">Find every pair · 3 matches in a row earns a Glimpse</div>
                </main>
            )}

            {/* end card */}
            <Modal open={!!end && !howto}>
                {end && (
                    <div className="text-center">
                        {end.newBest ? (
                            <motion.div initial={{ scale: 0, rotate: -12 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 12, delay: 0.25 }}
                                className="mx-auto inline-flex items-center gap-1.5 rounded-full bg-gradient-to-b from-yellow-200 to-amber-400 px-3 py-1 text-[11px] font-black tracking-[0.2em] text-amber-950 shadow-[0_4px_14px_rgba(251,191,36,0.45)]">
                                <Crown size={13} /> NEW BEST
                            </motion.div>
                        ) : <div className="text-[11px] font-black tracking-[0.35em] text-emerald-200/80">LEVEL {end.lv} CLEAR</div>}
                        <div className="mt-3 flex justify-center items-end gap-1">
                            {[1, 2, 3].map((i) => (
                                <motion.span key={i} initial={{ scale: 0, rotate: -40 }} animate={{ scale: i <= end.stars ? 1 : 0.85, rotate: 0 }} transition={{ delay: 0.25 + i * 0.25, type: 'spring', stiffness: 300, damping: 12 }}
                                    onAnimationComplete={() => { if (i <= end.stars) playSound('coin', { shakeScreen: false, haptic: false }); }}>
                                    <Star size={i === 2 ? 50 : 40} className={i <= end.stars ? 'fill-yellow-300 text-amber-500' : 'fill-black/30 text-white/25'} />
                                </motion.span>
                            ))}
                        </div>
                        <div className="mt-2 font-display text-[50px] font-black tabular-nums leading-none text-emerald-50" style={{ textShadow: '0 4px 0 rgba(0,0,0,.35), 0 0 24px rgba(110,231,183,.45)' }}>{end.score}</div>
                        <div className="mt-1 text-[12px] font-bold text-white/55">score{end.timeBonus ? ` · includes +${end.timeBonus} speed bonus` : ''}</div>
                        <div className="mt-2 flex items-center justify-center gap-1.5 text-sm font-bold text-amber-200"><Crown size={16} className="fill-amber-300 text-amber-400" /> Best {end.best}</div>
                        <div className="mt-4 grid grid-cols-2 gap-2">
                            {[['MOVES', end.moves], ['TIME', fmt(end.ms)]].map(([k, v]) => (
                                <div key={k} className="rounded-xl bg-black/30 border border-white/10 py-1.5">
                                    <div className="text-[10px] font-black tracking-[0.18em] text-white/50">{k}</div>
                                    <div className="font-mono text-base font-black text-emerald-100">{v}</div>
                                </div>
                            ))}
                        </div>
                        <p className="mt-3 text-[11px] font-bold text-emerald-200/80">
                            {end.stars < 3 ? `Finish in fewer moves for 3★ (${Math.max(1, end.moves - 2)} moves or less)` : end.lv > 0 ? `Next up: Level ${end.lv + 1} — keep the streak alive!` : 'Try Campaign Levels to unlock all star badges!'}
                        </p>
                        <div className="mt-4 flex gap-2">
                            <button onClick={() => navigate('/')} className="w-[46px] min-h-[48px] rounded-2xl bg-white/10 border border-white/15 grid place-items-center shrink-0" aria-label="Home"><House size={18} /></button>
                            <button onClick={toMap} className="w-[46px] min-h-[48px] rounded-2xl bg-white/10 border border-white/15 grid place-items-center shrink-0" aria-label="Levels"><MapIcon size={18} /></button>
                            <button onClick={() => startLevel(end.lv)} className="flex-1 min-h-[48px] rounded-2xl font-black bg-white/10 border border-white/15 flex items-center justify-center gap-1.5"><RotateCcw size={16} /> Again</button>
                            {end.lv > 0 && (
                                <button onClick={() => startLevel(end.lv + 1)} className={`flex-[1.3] min-h-[48px] ${CTA}`}>Next <ChevronRight size={18} /></button>
                            )}
                        </div>
                    </div>
                )}
            </Modal>

            {/* how to play */}
            <Modal open={howto} z={90}>
                <div className="text-[11px] font-black tracking-[0.35em] text-emerald-200/80 text-center">HOW TO PLAY</div>
                <div className="mt-1 font-display text-2xl font-extrabold text-center">Memory Flip</div>
                <div className="mt-4 space-y-2.5">
                    {[
                        ['1', 'Flip two cards', 'same picture = a pair stays open · different = they flip back'],
                        [<Star key="i" size={14} />, 'Fewer moves, more stars', 'matches in a row build a combo for bonus points'],
                        [<Eye key="i" size={14} />, 'Glimpse', `${GLIMPSE_FOR} matches in a row earn one · tap the eye to peek at every card for a moment`],
                    ].map(([icon, a, b], i) => (
                        <div key={a} className="flex items-start gap-3">
                            <span className="shrink-0 w-7 h-7 rounded-full grid place-items-center font-black text-sm text-[#04261b]" style={{ background: i === 2 ? 'linear-gradient(180deg,#fff3c4,#fbbf24)' : 'linear-gradient(180deg,#d1fae5,#34d399)' }}>{icon}</span>
                            <div className="min-w-0">
                                <div className="font-bold text-[14px] leading-tight">{a}</div>
                                <div className="text-[12px] text-white/60 leading-snug">{b}</div>
                            </div>
                        </div>
                    ))}
                </div>
                <button onClick={playFromHelp} className={`mt-5 w-full min-h-[48px] ${CTA}`}><Play size={18} fill="currentColor" /> Play</button>
            </Modal>
        </div>
    );
}
