import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Pause, Play, RotateCcw, Home as HomeIcon, Crown, HelpCircle, Star, CalendarDays, Flame, Sparkles } from 'lucide-react';
import { playSound, shake } from '../utils/audio';
import { reportGame } from '../utils/rewards';
import { adaptiveSkill } from '../utils/difficulty';

// ── Glow Maze ───────────────────────────────────────────────────
// Maze-chase arcade: Glim munches glow dots while four ghost-lights hunt it.
// Power orbs flip the hunt. Three original neon mazes rotate by stage.
// Twist: GLOW ECHO — munch a streak of dots without a pause and Glim drops a
// decoy echo of itself; every ghost-light is lured to it, and the first one to
// touch it is dazed.
// Engine is a plain object (state in closures, one rAF loop); React only draws
// the chrome, HUD and menus.

const BEST_KEY = 'sv_glowmaze_best';
const SEEN_KEY = 'sv_seen_glowmaze';
const STARS_KEY = 'sv_glowmaze_stars';
const DAILY_KEY = 'sv_glowmaze_daily';
const COLS = 19, ROWS = 23;
const ECHO_AT = 24;      // dots in one unbroken streak
const ECHO_GAP = 1.1;    // seconds without a dot breaks the streak
const ECHO_TIME = 4.5;
const EXTRA_LIFE_AT = 10000;

const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, String(v)); } catch { /* storage blocked */ } },
    json(k, d) { try { return JSON.parse(localStorage.getItem(k) || '') ?? d; } catch { return d; } },
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function rr(x, X, Y, w, h, r) {
    const q = Math.min(r, w / 2, h / 2);
    x.beginPath();
    x.moveTo(X + q, Y); x.lineTo(X + w - q, Y); x.arcTo(X + w, Y, X + w, Y + q, q);
    x.lineTo(X + w, Y + h - q); x.arcTo(X + w, Y + h, X + w - q, Y + h, q);
    x.lineTo(X + q, Y + h); x.arcTo(X, Y + h, X, Y + h - q, q);
    x.lineTo(X, Y + q); x.arcTo(X, Y, X + q, Y, q); x.closePath();
}
const modn = (a, n) => ((a % n) + n) % n;
const DX = [0, -1, 0, 1], DY = [-1, 0, 1, 0]; // up, left, down, right
const opp = (d) => (d + 2) % 4;
const ANG = [0, -Math.PI / 2, Math.PI, Math.PI / 2];

// Our own mazes, 19×23, mirror-symmetric, no dead ends.
// # wall · . dot · o power orb · ' ' empty lane · T tunnel mouth · - house door · G house · P start
const MAZES = [
    {
        name: 'Halo',
        theme: { neon: '#4d8bff', core: '#cfe0ff', wallA: '#16224f', wallB: '#0b1333', floor: '#04071a', glow: '77,139,255' },
        rows: [
            '###################',
            '#o...#.......#...o#',
            '#.##.#.#####.#.##.#',
            '#.................#',
            '#.##.###.#.###.##.#',
            '#.##.#...#...#.##.#',
            '#....#.#####.#....#',
            '###.##.#####.##.###',
            '###.#.........#.###',
            '###.#.###-###.#.###',
            'T  ...#GGGGG#...  T',
            '###.#.#######.#.###',
            '###.#.........#.###',
            '#.....#.###.#.....#',
            '#.###.#.....#.###.#',
            '#o..#.##.#.##.#..o#',
            '###.#....P....#.###',
            '#...#.##.#.##.#...#',
            '#.###.#..#..#.###.#',
            '#.....#.###.#.....#',
            '#.###.#.###.#.###.#',
            '#.................#',
            '###################',
        ],
    },
    {
        name: 'Lotus',
        theme: { neon: '#d05cff', core: '#f4d6ff', wallA: '#2c1349', wallB: '#160a2b', floor: '#08041a', glow: '208,92,255' },
        rows: [
            '###################',
            '#o...............o#',
            '#.###.#.#.#.#.###.#',
            '#.....#.#.#.#.....#',
            '###.#.........#.###',
            'T  .#.##.#.##.#.  T',
            '###.#....#....#.###',
            '#...###.###.###...#',
            '#.#.............#.#',
            '#.#.#.###-###.#.#.#',
            '#...#.#GGGGG#.#...#',
            '#.#.#.#######.#.#.#',
            '#.#.#.........#.#.#',
            '#.#...##.#.##...#.#',
            '#.###.#..P..#.###.#',
            '#.....#.###.#.....#',
            '###.#.........#.###',
            'T  .#.###.###.#.  T',
            '###.#...#.#...#.###',
            '#o..###.#.#.###..o#',
            '#.#.....#.#.....#.#',
            '#...###.....###...#',
            '###################',
        ],
    },
    {
        name: 'Spires',
        theme: { neon: '#2fe0b0', core: '#ccfff0', wallA: '#0e3437', wallB: '#081c22', floor: '#030f12', glow: '47,224,176' },
        rows: [
            '###################',
            '#o..#.........#..o#',
            '#.#.#.#.###.#.#.#.#',
            '#.#...#.....#...#.#',
            '#.###.###.###.###.#',
            '#.................#',
            '###.#.###-###.#.###',
            'T  .#.#GGGGG#.#.  T',
            '###.#.#######.#.###',
            '#...#.........#...#',
            '#.#.#.###.###.#.#.#',
            '#.#...#.....#...#.#',
            '#.###.#.###.#.###.#',
            '#o....#..P..#....o#',
            '###.#.###.###.#.###',
            '#...#.........#...#',
            '#.#####.#.#.#####.#',
            '#.......#.#.......#',
            '#.#.###.#.#.###.#.#',
            '#.#.#.........#.#.#',
            '#.#.#.#######.#.#.#',
            '#.................#',
            '###################',
        ],
    },
];

const GHOSTS = [
    { name: 'Ember', color: '#ff4d6d', role: 'chases you', corner: [COLS - 2, -3] },
    { name: 'Lumen', color: '#ff7ae0', role: 'cuts you off', corner: [1, -3] },
    { name: 'Volt', color: '#3de0ff', role: 'flanks with Ember', corner: [COLS - 1, ROWS + 2] },
    { name: 'Wisp', color: '#ffb13d', role: 'wanders', corner: [0, ROWS + 2] },
];
const FRIGHT = '#4f52ff', PALE = '#e6e9ff';

const TREATS = [
    { key: 'berry', name: 'Glow Berry', pts: 100 },
    { key: 'star', name: 'Star Candy', pts: 300 },
    { key: 'drop', name: 'Moon Drop', pts: 500 },
    { key: 'gem', name: 'Crystal', pts: 700 },
    { key: 'comet', name: 'Comet Pop', pts: 1000 },
    { key: 'sun', name: 'Sun Gem', pts: 2000 },
];
const treatFor = (lvl) => TREATS[Math.min(TREATS.length - 1, lvl <= 5 ? lvl - 1 : 4 + Math.floor((lvl - 6) / 2))];

const DAILY_MODS = [
    { id: 'rush', name: 'Ghost Rush', desc: 'Ghost-lights 18% faster · score ×1.5', ghost: 1.18, mult: 1.5 },
    { id: 'glow', name: 'Long Glow', desc: 'Power orbs last 60% longer · ghosts worth ×2', fright: 1.6, ghostMult: 2 },
    { id: 'feast', name: 'Treat Feast', desc: 'Four treats per stage, each worth ×2', treats: 4, treatMult: 2 },
    { id: 'echo', name: 'Echo Storm', desc: 'Your echo charges after just 14 dots', echoAt: 14 },
    { id: 'swift', name: 'Swift Glim', desc: 'You run 12% faster · so do they · score ×1.2', player: 1.12, ghost: 1.1, mult: 1.2 },
];
const dayNum = () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 864e5);
const todaysMod = () => DAILY_MODS[modn(dayNum() * 7 + 3, DAILY_MODS.length)];
function dailyInfo() {
    const d = store.json(DAILY_KEY, {}) || {};
    const today = dayNum();
    const streak = d.day === today || d.day === today - 1 ? d.streak || 0 : 0;
    return { playedToday: d.day === today, streak, best: d.day === today ? d.best || 0 : 0 };
}
function recordDaily(score) {
    const d = store.json(DAILY_KEY, {}) || {};
    const today = dayNum();
    let streak = d.streak || 0;
    if (d.day !== today) streak = d.day === today - 1 ? streak + 1 : 1;
    store.set(DAILY_KEY, JSON.stringify({ day: today, streak, best: Math.max(d.day === today ? d.best || 0 : 0, score) }));
    return streak;
}

function createMazeEngine(canvas, emit) {
    const ctx = canvas.getContext('2d');
    const skill = adaptiveSkill('/glowmaze');
    const g = {
        phase: 'start', level: 1, lives: 3, score: 0, best: Number(store.get(BEST_KEY, 0)) || 0, newBest: false,
        mod: {}, daily: false, dailyStreak: 0,
        maze: null, dotsLeft: 0, dotsTotal: 0, dotsEaten: 0, totalDots: 0, ghostsEaten: 0,
        player: null, ghosts: [], want: -1, wantT: 0,
        modeIdx: 0, modeT: 0, frightT: 0, frightMax: 1, chain: 0, lifeT: 0, freeze: 0,
        streak: 0, streakT: 0, echo: null, echoes: 0, treat: null, treatsSpawned: 0, extraGiven: false,
        stageDeaths: 0, stageGhosts: 0, stageStars: 0, banner: null, readyT: 0, dieT: 0, clearT: 0,
        fx: [], popups: [], t: 0, sndT: 0,
        TW: 16, TH: 16, m: 16, dpr: 1, cssW: 0, cssH: 0, availW: 300, availH: 400,
        mazeLayer: null, dotsLayer: null, mazeDirty: true, dotsDirty: true, dirty: true, spr: null,
    };
    let raf = 0, last = 0, lastKey = '', drag = null;

    function push() {
        const ui = {
            phase: g.phase, score: g.score, best: Math.max(g.best, g.score), level: g.level, lives: g.lives, newBest: g.newBest,
            dotsLeft: g.dotsLeft, dotsTotal: g.dotsTotal, echo: g.echo ? 1 : Math.min(1, g.streak / (g.mod.echoAt || ECHO_AT)),
            echoOn: !!g.echo, ghostsEaten: g.ghostsEaten, totalDots: g.totalDots, daily: g.daily, dailyStreak: g.dailyStreak,
            maze: g.maze ? g.maze.M.name : MAZES[0].name, echoes: g.echoes,
        };
        const key = Object.values(ui).join('|');
        if (key !== lastKey) { lastKey = key; emit(ui); }
    }

    // ── maze ───────────────────────────────────────────────────
    function loadMaze(level) {
        const M = MAZES[(level - 1) % MAZES.length];
        const cells = M.rows.map((r) => r.split(''));
        let door = null, start = null, total = 0;
        const tunnel = new Array(ROWS).fill(false);
        for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
            const ch = cells[r][c];
            if (ch === '-') door = { c, r };
            else if (ch === 'P') { start = { c, r }; cells[r][c] = ' '; }
            else if (ch === 'T') tunnel[r] = true;
            else if (ch === '.' || ch === 'o') total++;
        }
        g.maze = { M, cells, door, start, tunnel, hr: door.r + 1, theme: M.theme, treatAt: { c: door.c, r: door.r + 3 } };
        g.dotsLeft = total; g.dotsTotal = total; g.dotsEaten = 0;
        g.treat = null; g.treatsSpawned = 0;
        g.stageDeaths = 0; g.stageGhosts = 0;
        g.mazeDirty = true; g.dotsDirty = true;
    }
    function walkable(c, r) {
        if (r < 0 || r >= ROWS) return false;
        const ch = g.maze.cells[r][modn(c, COLS)];
        return ch !== '#' && ch !== '-' && ch !== 'G';
    }

    function speeds() {
        const L = Math.min(g.level - 1, 9);
        return {
            player: (6.2 + L * 0.17) * (g.mod.player || 1),
            ghost: (5.6 + L * 0.21 + skill * 0.35) * (g.mod.ghost || 1),
        };
    }
    function modeTable() { return g.level >= 3 ? [5, 22, 5, 22, 3, Infinity] : [7, 20, 7, 20, 5, Infinity]; }

    function resetActors() {
        const { start, door, hr } = g.maze;
        g.player = { x: start.c, y: start.r, dir: 1, face: 1, moving: false, chomp: 0, sq: 0 };
        g.want = -1;
        const relScale = Math.max(0.4, 1 - (g.level - 1) * 0.12);
        g.ghosts = GHOSTS.map((G, i) => ({
            i, x: i === 0 ? door.c : door.c + [0, -2, 0, 2][i], y: i === 0 ? door.r - 1 : hr,
            dir: 1, state: i === 0 ? 'active' : 'house', relT: [0, 1, 5, 9][i] * relScale,
            fright: false, dazed: 0, ang: ANG[1],
        }));
        g.modeIdx = 0; g.modeT = 0; g.frightT = 0; g.chain = 0; g.lifeT = 0; g.freeze = 0;
        g.echo = null; g.streak = 0; g.streakT = 0; g.treat = null;
    }

    // ── sizing + cached art ───────────────────────────────────
    function fit() {
        const tw0 = g.availW / COLS, th0 = g.availH / ROWS;
        let TW, TH;
        if (th0 >= tw0) { TW = tw0; TH = Math.min(th0, tw0 * 1.3); } else { TH = th0; TW = th0; }
        TW = Math.max(9, Math.floor(TW * 4) / 4); TH = Math.max(9, Math.floor(TH * 4) / 4);
        g.TW = TW; g.TH = TH; g.m = Math.min(TW, TH);
        g.cssW = Math.round(COLS * TW); g.cssH = Math.round(ROWS * TH);
        g.dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.round(g.cssW * g.dpr); canvas.height = Math.round(g.cssH * g.dpr);
        canvas.style.width = g.cssW + 'px'; canvas.style.height = g.cssH + 'px';
        g.mazeLayer = makeLayer(); g.dotsLayer = makeLayer();
        g.mazeDirty = true; g.dotsDirty = true; g.dirty = true;
        buildSprites();
    }
    function makeLayer() { const c = document.createElement('canvas'); c.width = canvas.width; c.height = canvas.height; return c; }
    function sprite(w, h, paint) {
        const cv = document.createElement('canvas');
        cv.width = Math.max(2, Math.ceil(w * g.dpr)); cv.height = Math.max(2, Math.ceil(h * g.dpr));
        const x = cv.getContext('2d');
        x.scale(g.dpr, g.dpr);
        paint(x, w, h);
        return { cv, w, h };
    }
    const glowPaint = (rgb, a) => (x, w, h) => {
        const rg = x.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
        rg.addColorStop(0, `rgba(${rgb},${a})`); rg.addColorStop(0.4, `rgba(${rgb},${a * 0.35})`); rg.addColorStop(1, `rgba(${rgb},0)`);
        x.fillStyle = rg; x.fillRect(0, 0, w, h);
    };
    const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const shade = (h, k) => { const c = hexRgb(h); const t = k > 0 ? 255 : 0; const a = Math.abs(k); return `rgb(${c.map((v) => Math.round(v + (t - v) * a)).join(',')})`; };

    function ghostSprite(color) {
        const r = g.m * 0.43, S = r * 3.8;
        return sprite(S, S, (x, w) => {
            const c = w / 2;
            const rgb = hexRgb(color).join(',');
            glowPaint(rgb, 0.45)(x, w, w);
            x.beginPath();
            x.moveTo(c - r, c);
            x.arc(c, c, r, Math.PI, 0);
            x.bezierCurveTo(c + r, c + r * 0.75, c + r * 0.5, c + r * 0.95, c + r * 0.18, c + r * 1.6);
            x.quadraticCurveTo(c + r * 0.02, c + r * 1.1, c - r * 0.22, c + r * 1.38);
            x.bezierCurveTo(c - r * 0.55, c + r * 0.95, c - r, c + r * 0.72, c - r, c);
            x.closePath();
            const bg = x.createRadialGradient(c - r * 0.35, c - r * 0.45, r * 0.1, c, c + r * 0.2, r * 1.6);
            bg.addColorStop(0, shade(color, 0.6)); bg.addColorStop(0.45, color); bg.addColorStop(1, shade(color, -0.45));
            x.fillStyle = bg; x.fill();
            x.strokeStyle = 'rgba(255,255,255,0.25)'; x.lineWidth = Math.max(0.6, r * 0.06); x.stroke();
            x.fillStyle = 'rgba(255,255,255,0.55)';
            x.beginPath(); x.ellipse(c - r * 0.38, c - r * 0.5, r * 0.28, r * 0.15, -0.6, 0, Math.PI * 2); x.fill();
        });
    }
    function treatSprite(key) {
        const s = g.m * 0.5, S = s * 3.4;
        return sprite(S, S, (x, w) => {
            const c = w / 2;
            const col = { berry: '#ff4f9a', star: '#ffd23d', drop: '#56e0ff', gem: '#8f7bff', comet: '#ff8a3d', sun: '#ffc93d' }[key];
            glowPaint(hexRgb(col).join(','), 0.55)(x, w, w);
            const gloss = (cx, cy, rr, base) => {
                const gr = x.createRadialGradient(cx - rr * 0.35, cy - rr * 0.4, rr * 0.1, cx, cy, rr);
                gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.3, shade(base, 0.35)); gr.addColorStop(1, shade(base, -0.35));
                return gr;
            };
            x.lineJoin = 'round';
            if (key === 'berry') {
                x.fillStyle = '#3dff8a';
                x.beginPath(); x.ellipse(c + s * 0.15, c - s * 0.72, s * 0.32, s * 0.14, -0.5, 0, Math.PI * 2); x.fill();
                for (const [dx, dy] of [[-0.32, 0.05], [0.32, 0.05], [0, 0.4]]) {
                    x.fillStyle = gloss(c + dx * s, c + dy * s, s * 0.42, col);
                    x.beginPath(); x.arc(c + dx * s, c + dy * s, s * 0.42, 0, Math.PI * 2); x.fill();
                }
            } else if (key === 'star' || key === 'sun') {
                const n = key === 'star' ? 5 : 8, ro = s * (key === 'star' ? 0.95 : 0.85), ri = s * (key === 'star' ? 0.42 : 0.6);
                x.beginPath();
                for (let i = 0; i < n * 2; i++) { const a = -Math.PI / 2 + (i * Math.PI) / n; const rr = i % 2 ? ri : ro; x.lineTo(c + Math.cos(a) * rr, c + Math.sin(a) * rr); }
                x.closePath(); x.fillStyle = gloss(c, c, ro, col); x.fill();
                x.strokeStyle = 'rgba(255,255,255,0.6)'; x.lineWidth = s * 0.06; x.stroke();
                if (key === 'sun') { x.fillStyle = gloss(c, c, s * 0.42, '#ff8a3d'); x.beginPath(); x.arc(c, c, s * 0.42, 0, Math.PI * 2); x.fill(); }
            } else if (key === 'drop') {
                x.beginPath();
                x.moveTo(c, c - s * 0.95);
                x.bezierCurveTo(c + s * 0.4, c - s * 0.4, c + s * 0.75, c + s * 0.05, c + s * 0.7, c + s * 0.35);
                x.arc(c, c + s * 0.35, s * 0.7, 0, Math.PI);
                x.bezierCurveTo(c - s * 0.75, c + s * 0.05, c - s * 0.4, c - s * 0.4, c, c - s * 0.95);
                x.fillStyle = gloss(c, c + s * 0.2, s * 0.9, col); x.fill();
            } else if (key === 'gem') {
                x.beginPath();
                x.moveTo(c - s * 0.8, c - s * 0.25); x.lineTo(c - s * 0.45, c - s * 0.7); x.lineTo(c + s * 0.45, c - s * 0.7);
                x.lineTo(c + s * 0.8, c - s * 0.25); x.lineTo(c, c + s * 0.9); x.closePath();
                x.fillStyle = gloss(c, c - s * 0.2, s, col); x.fill();
                x.strokeStyle = 'rgba(255,255,255,0.55)'; x.lineWidth = s * 0.06;
                x.beginPath(); x.moveTo(c - s * 0.8, c - s * 0.25); x.lineTo(c + s * 0.8, c - s * 0.25); x.moveTo(c - s * 0.2, c - s * 0.7); x.lineTo(c, c + s * 0.9); x.lineTo(c + s * 0.2, c - s * 0.7); x.stroke();
            } else {
                x.strokeStyle = 'rgba(255,190,90,0.6)'; x.lineCap = 'round';
                for (let i = 0; i < 3; i++) { x.lineWidth = s * (0.22 - i * 0.05); x.beginPath(); x.moveTo(c + s * 0.2, c - s * 0.1 + i * s * 0.18); x.lineTo(c + s * 1.1, c - s * 0.6 + i * s * 0.3); x.stroke(); }
                x.fillStyle = gloss(c - s * 0.15, c + s * 0.1, s * 0.62, col);
                x.beginPath(); x.arc(c - s * 0.15, c + s * 0.1, s * 0.62, 0, Math.PI * 2); x.fill();
            }
        });
    }
    function buildSprites() {
        const m = g.m;
        const pr = m * 0.47;
        const hero = sprite(pr * 3.4, pr * 3.4, (x, w) => {
            const c = w / 2;
            glowPaint('255,206,61', 0.55)(x, w, w);
            const bg = x.createRadialGradient(c - pr * 0.35, c - pr * 0.45, pr * 0.08, c, c, pr);
            bg.addColorStop(0, '#fffbe3'); bg.addColorStop(0.42, '#ffd84a'); bg.addColorStop(1, '#ff8f1f');
            x.fillStyle = bg; x.beginPath(); x.arc(c, c, pr, 0, Math.PI * 2); x.fill();
            x.strokeStyle = 'rgba(150,60,0,0.35)'; x.lineWidth = pr * 0.08;
            x.beginPath(); x.arc(c, c, pr * 0.95, 0.15 * Math.PI, 0.85 * Math.PI); x.stroke();
            x.fillStyle = 'rgba(255,255,255,0.75)';
            x.beginPath(); x.ellipse(c - pr * 0.35, c - pr * 0.5, pr * 0.3, pr * 0.16, -0.55, 0, Math.PI * 2); x.fill();
        });
        const ghosts = GHOSTS.map((G) => ghostSprite(G.color));
        const treats = {};
        for (const T of TREATS) treats[T.key] = treatSprite(T.key);
        g.spr = {
            pr, hero, ghosts, fright: ghostSprite(FRIGHT), pale: ghostSprite(PALE), treats,
            dot: sprite(m * 0.7, m * 0.7, (x, w) => {
                glowPaint('255,214,130', 0.5)(x, w, w);
                x.fillStyle = '#fff1c2'; x.beginPath(); x.arc(w / 2, w / 2, m * 0.1, 0, Math.PI * 2); x.fill();
            }),
            orb: sprite(m * 1.9, m * 1.9, (x, w) => {
                const c = w / 2;
                glowPaint('255,140,230', 0.7)(x, w, w);
                const og = x.createRadialGradient(c - m * 0.1, c - m * 0.1, m * 0.02, c, c, m * 0.3);
                og.addColorStop(0, '#ffffff'); og.addColorStop(0.5, '#ffd0f4'); og.addColorStop(1, '#ff6ad5');
                x.fillStyle = og; x.beginPath(); x.arc(c, c, m * 0.3, 0, Math.PI * 2); x.fill();
            }),
            echoGlow: sprite(m * 3, m * 3, glowPaint('140,220,255', 0.6)),
            soft: sprite(m * 2, m * 2, glowPaint('255,255,255', 0.5)),
        };
    }
    const blit = (sp, cx, cy, w = sp.w, h = sp.h) => ctx.drawImage(sp.cv, cx - w / 2, cy - h / 2, w, h);
    const PX = (c) => (c + 0.5) * g.TW;
    const PY = (r) => (r + 0.5) * g.TH;

    function drawMaze() {
        const x = g.mazeLayer.getContext('2d');
        const { TW, TH, m, cssW, cssH } = g;
        const th = g.maze.theme;
        x.setTransform(g.dpr, 0, 0, g.dpr, 0, 0);
        const wg = x.createLinearGradient(0, 0, cssW, cssH);
        wg.addColorStop(0, th.wallA); wg.addColorStop(1, th.wallB);
        x.fillStyle = wg; x.fillRect(0, 0, cssW, cssH);
        // faint diagonal sheen across the wall blocks
        x.save();
        x.globalAlpha = 0.06; x.strokeStyle = '#ffffff'; x.lineWidth = 1;
        for (let k = -cssH; k < cssW; k += 9) { x.beginPath(); x.moveTo(k, 0); x.lineTo(k + cssH, cssH); x.stroke(); }
        x.restore();
        const path = new Path2D();
        for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
            if (!walkable(c, r)) continue;
            path.moveTo(PX(c), PY(r)); path.lineTo(PX(c) + 0.01, PY(r));
            if (c + 1 < COLS ? walkable(c + 1, r) : g.maze.tunnel[r]) { path.moveTo(PX(c), PY(r)); path.lineTo(PX(c + 1), PY(r)); }
            if (c === 0 && g.maze.tunnel[r]) { path.moveTo(PX(0), PY(r)); path.lineTo(PX(-1), PY(r)); }
            if (walkable(c, r + 1)) { path.moveTo(PX(c), PY(r)); path.lineTo(PX(c), PY(r + 1)); }
        }
        const W = m * 0.84, e = Math.max(1.4, m * 0.1);
        x.lineCap = 'round'; x.lineJoin = 'round';
        x.strokeStyle = th.neon; x.lineWidth = W + 2 * e;
        x.shadowColor = th.neon; x.shadowBlur = m * 0.75;
        x.stroke(path);
        x.shadowBlur = 0;
        x.stroke(path);
        x.strokeStyle = th.core; x.lineWidth = W + e * 0.75; x.stroke(path);
        x.strokeStyle = th.floor; x.lineWidth = W; x.stroke(path);
        // ghost house
        const { door, hr } = g.maze;
        const hx0 = (door.c - 2) * TW - TW * 0.25, hx1 = (door.c + 3) * TW + TW * 0.25;
        const hy0 = hr * TH - TH * 0.3, hy1 = (hr + 1) * TH + TH * 0.3;
        const rad = Math.min(TW, TH) * 0.45;
        rr(x, hx0, hy0, hx1 - hx0, hy1 - hy0, rad);
        x.fillStyle = th.floor; x.fill();
        x.strokeStyle = th.neon; x.lineWidth = e * 1.1; x.shadowColor = th.neon; x.shadowBlur = m * 0.5; x.stroke(); x.shadowBlur = 0;
        x.strokeStyle = th.core; x.lineWidth = e * 0.45; x.stroke();
        x.fillStyle = th.floor; x.fillRect(door.c * TW + TW * 0.08, hy0 - e, TW * 0.84, e * 2);
        x.fillStyle = '#ff9de8'; x.shadowColor = '#ff7ae0'; x.shadowBlur = m * 0.4;
        x.fillRect(door.c * TW + TW * 0.1, hy0 - e * 0.35, TW * 0.8, e * 0.7); x.shadowBlur = 0;
        const hg = x.createRadialGradient(PX(door.c), PY(hr), 0, PX(door.c), PY(hr), TW * 3);
        hg.addColorStop(0, `rgba(${th.glow},0.16)`); hg.addColorStop(1, `rgba(${th.glow},0)`);
        x.fillStyle = hg; x.fillRect(hx0, hy0, hx1 - hx0, hy1 - hy0);
        g.mazeDirty = false;
    }
    function drawDots() {
        const x = g.dotsLayer.getContext('2d');
        x.setTransform(1, 0, 0, 1, 0, 0);
        x.clearRect(0, 0, g.dotsLayer.width, g.dotsLayer.height);
        x.setTransform(g.dpr, 0, 0, g.dpr, 0, 0);
        const sp = g.spr.dot;
        for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
            if (g.maze.cells[r][c] === '.') x.drawImage(sp.cv, PX(c) - sp.w / 2, PY(r) - sp.h / 2, sp.w, sp.h);
        }
        g.dotsDirty = false;
    }

    // ── fx ─────────────────────────────────────────────────────
    function burst(px, py, color, n, spd = 90) {
        for (let i = 0; i < n; i++) {
            const a = Math.random() * Math.PI * 2, s = spd * (0.3 + Math.random());
            g.fx.push({ x: px, y: py, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0, max: 0.35 + Math.random() * 0.4, color, size: 1.2 + Math.random() * 2.2 });
        }
        if (g.fx.length > 220) g.fx.splice(0, g.fx.length - 220);
    }
    function popup(px, py, text, color, big) { g.popups.push({ x: px, y: py, text, color, t: 0, big }); }
    function sfx(type, gap = 60, opts) {
        const now = performance.now();
        if (now - g.sndT < gap) return;
        g.sndT = now;
        playSound(type, { shakeScreen: false, ...opts });
    }
    const mult = () => g.mod.mult || 1;
    function addScore(n) {
        g.score += Math.round(n * mult());
        if (!g.extraGiven && g.score >= EXTRA_LIFE_AT) {
            g.extraGiven = true;
            if (g.lives < 5) { g.lives++; popup(PX(g.player.x), PY(g.player.y) - g.m, '+1 LIFE', '#7dffb0', true); playSound('ladder', { shakeScreen: false }); }
        }
    }

    // ── movement core: step along the grid, deciding at every tile centre ──
    function wrapX(e) { if (e.x < -0.5) e.x += COLS; else if (e.x > COLS - 0.5) e.x -= COLS; }
    function advance(e, dist, onCenter) {
        let guard = 0;
        while (dist > 1e-6 && guard++ < 24) {
            const horiz = DX[e.dir] !== 0;
            const s = horiz ? DX[e.dir] : DY[e.dir];
            const along = horiz ? e.x : e.y;
            // standing exactly on a centre facing a wall (e.g. reversed right after a turn): re-decide first
            if (Math.abs(along - Math.round(along)) < 1e-6 && !walkable(Math.round(e.x) + DX[e.dir], Math.round(e.y) + DY[e.dir])) {
                if (!onCenter(e)) return;
                if (!walkable(Math.round(e.x) + DX[e.dir], Math.round(e.y) + DY[e.dir])) return;
                continue;
            }
            const target = s > 0 ? Math.floor(along + 1e-6) + 1 : Math.ceil(along - 1e-6) - 1;
            const to = Math.abs(target - along);
            if (dist < to) {
                if (horiz) e.x += s * dist; else e.y += s * dist;
                dist = 0;
                wrapX(e);
            } else {
                if (horiz) e.x = target; else e.y = target;
                dist -= to;
                wrapX(e);
                if (!onCenter(e)) return;
            }
        }
    }

    // ── player ─────────────────────────────────────────────────
    function setWant(d) {
        if (g.phase !== 'play' && g.phase !== 'ready') return;
        const p = g.player;
        if (!p) return;
        if (p.moving && d === opp(p.dir)) { p.dir = d; p.face = d; g.want = -1; return; }
        if (p.moving && d !== p.dir) {
            // forgiveness: a turn pressed just after passing a junction snaps back and takes it
            const horiz = DX[p.dir] !== 0;
            const s = horiz ? DX[p.dir] : DY[p.dir];
            const along = horiz ? p.x : p.y;
            const lastC = s > 0 ? Math.floor(along + 1e-6) : Math.ceil(along - 1e-6);
            const past = Math.abs(along - lastC);
            const c = horiz ? lastC : Math.round(p.x), r = horiz ? Math.round(p.y) : lastC;
            if (past > 0 && past < 0.3 && walkable(c + DX[d], r + DY[d])) {
                if (horiz) p.x = lastC; else p.y = lastC;
                wrapX(p);
                p.dir = d; p.face = d; g.want = -1;
                return;
            }
        }
        g.want = d; g.wantT = 0;
    }
    function playerCenter(p) {
        const c = modn(Math.round(p.x), COLS), r = Math.round(p.y);
        eatAt(c, r);
        if (g.phase !== 'play') return false;
        if (g.want >= 0 && walkable(c + DX[g.want], r + DY[g.want])) { p.dir = g.want; p.face = g.want; g.want = -1; }
        if (!walkable(c + DX[p.dir], r + DY[p.dir])) { p.moving = false; return false; }
        return true;
    }
    function eatAt(c, r) {
        const cells = g.maze.cells;
        const ch = cells[r][c];
        if (ch !== '.' && ch !== 'o') return;
        cells[r][c] = ' ';
        g.dotsLeft--; g.dotsEaten++; g.totalDots++;
        g.streak++; g.streakT = 0;
        if (ch === '.') {
            g.dotsDirty = true;
            addScore(10);
            sfx('step', 55, { haptic: false });
        } else {
            addScore(50);
            startFright();
            burst(PX(c), PY(r), '#ff9de8', 14, 110);
            playSound('boost', { shakeScreen: false });
        }
        const echoAt = g.mod.echoAt || ECHO_AT;
        if (g.streak >= echoAt && !g.echo) dropEcho();
        const n = g.mod.treats || 2;
        const nextAt = Math.round(g.dotsTotal * (g.treatsSpawned + 1) / (n + 1));
        if (g.treatsSpawned < n && g.dotsEaten >= nextAt) {
            g.treatsSpawned++;
            g.treat = { ...treatFor(g.level), t: 9.5, age: 0 };
        }
        if (g.dotsLeft <= 0) stageClear();
    }
    function dropEcho() {
        const p = g.player;
        g.echo = { x: Math.round(p.x), y: Math.round(p.y), t: ECHO_TIME, age: 0 };
        g.streak = 0; g.echoes++;
        burst(PX(g.echo.x), PY(g.echo.y), '#8cdcff', 16, 100);
        popup(PX(g.echo.x), PY(g.echo.y) - g.m * 0.8, 'ECHO!', '#8cdcff', true);
        playSound('draw', { shakeScreen: false });
    }

    // ── ghosts ─────────────────────────────────────────────────
    function startFright() {
        const dur = Math.max(2.2, 7 - (g.level - 1) * 0.55) * (g.mod.fright || 1);
        g.frightT = dur; g.frightMax = dur; g.chain = 0;
        for (const gh of g.ghosts) {
            if (gh.state === 'eaten' || gh.state === 'enter') continue;
            gh.fright = true;
            if (gh.state === 'active') gh.dir = opp(gh.dir);
        }
    }
    function ghostTarget(gh) {
        const p = g.player;
        const pc = Math.round(p.x), pr = Math.round(p.y);
        if (gh.state === 'eaten') return [g.maze.door.c, g.maze.door.r - 1];
        if (g.echo) return [g.echo.x, g.echo.y];
        const scatter = g.modeIdx % 2 === 0;
        const G = GHOSTS[gh.i];
        if (scatter && !(gh.i === 0 && g.dotsLeft < 20)) return G.corner;
        if (gh.i === 0) return [pc, pr];
        if (gh.i === 1) return [pc + DX[p.face] * 4, pr + DY[p.face] * 4];
        if (gh.i === 2) {
            const e = g.ghosts[0];
            const vx = pc + DX[p.face] * 2, vy = pr + DY[p.face] * 2;
            return [vx * 2 - Math.round(e.x), vy * 2 - Math.round(e.y)];
        }
        const d = Math.hypot(gh.x - p.x, gh.y - p.y);
        return d > 6 ? [pc, pr] : G.corner;
    }
    function ghostCenter(gh) {
        const c = modn(Math.round(gh.x), COLS), r = Math.round(gh.y);
        const { door } = g.maze;
        if (gh.state === 'eaten' && c === door.c && r === door.r - 1) { gh.state = 'enter'; gh.x = c; gh.y = r; return false; }
        const opts = [];
        for (let d = 0; d < 4; d++) if (d !== opp(gh.dir) && walkable(c + DX[d], r + DY[d])) opts.push(d);
        if (!opts.length) { gh.dir = opp(gh.dir); return true; }
        if (gh.fright && gh.state === 'active') { gh.dir = opts[Math.floor(Math.random() * opts.length)]; return true; }
        const [tx, ty] = ghostTarget(gh);
        let best = opts[0], bd = Infinity;
        for (const d of opts) {
            const dd = (c + DX[d] - tx) ** 2 + (r + DY[d] - ty) ** 2;
            if (dd < bd - 1e-9) { bd = dd; best = d; }
        }
        gh.dir = best;
        return true;
    }
    function moveToward(gh, tx, ty, dist) {
        const dx = tx - gh.x, dy = ty - gh.y;
        if (Math.abs(dx) > 1e-4) { const s = Math.min(Math.abs(dx), dist); gh.x += Math.sign(dx) * s; gh.dir = dx > 0 ? 3 : 1; return Math.abs(dx) <= dist && Math.abs(dy) < 1e-4; }
        const s = Math.min(Math.abs(dy), dist); gh.y += Math.sign(dy) * s; gh.dir = dy > 0 ? 2 : 0;
        return Math.abs(dy) <= dist;
    }
    function updateGhost(gh, h, sp) {
        const { door, hr, tunnel } = g.maze;
        if (gh.dazed > 0) { gh.dazed -= h; return; }
        if (gh.state === 'house') {
            gh.y = hr + Math.sin(g.t * 4 + gh.i * 1.7) * 0.22;
            if (g.lifeT >= gh.relT) gh.state = 'leave';
            return;
        }
        if (gh.state === 'leave') {
            const dist = 3.2 * h;
            if (Math.abs(gh.x - door.c) > 1e-4) moveToward(gh, door.c, gh.y, dist);
            else if (Math.abs(gh.y - hr) > 1e-4 && gh.y > hr) moveToward(gh, door.c, hr, dist);
            else if (moveToward(gh, door.c, door.r - 1, dist)) {
                gh.x = door.c; gh.y = door.r - 1; gh.state = 'active';
                gh.dir = Math.random() < 0.5 ? 1 : 3;
            }
            return;
        }
        if (gh.state === 'enter') {
            if (moveToward(gh, door.c, hr, 6 * h)) { gh.y = hr; gh.fright = false; gh.state = 'leave'; }
            return;
        }
        let speed = sp.ghost;
        if (gh.state === 'eaten') speed = 13;
        else if (gh.fright) speed *= 0.58;
        else if (tunnel[Math.round(gh.y)] && (gh.x < 3.5 || gh.x > COLS - 4.5)) speed *= 0.5;
        else if (gh.i === 0 && g.dotsLeft < 20) speed *= 1.06;
        advance(gh, speed * h, ghostCenter);
    }

    // ── game flow ──────────────────────────────────────────────
    function beginStage() {
        resetActors();
        g.phase = 'ready'; g.readyT = 0;
        g.banner = { text: `STAGE ${g.level}`, sub: g.maze.M.name.toUpperCase(), goals: true, t: 0, dur: 2.1 };
        playSound('join', { haptic: false });
    }
    function newGame(daily) {
        Object.assign(g, {
            level: 1, lives: 3, score: 0, newBest: false, totalDots: 0, ghostsEaten: 0, echoes: 0, extraGiven: false,
            fx: [], popups: [], daily: !!daily, mod: daily ? todaysMod() : {}, dailyStreak: dailyInfo().streak,
        });
        loadMaze(1);
        beginStage();
        push();
    }
    function die() {
        g.phase = 'dying'; g.dieT = 0;
        g.stageDeaths++;
        burst(PX(g.player.x), PY(g.player.y), '#ffd84a', 26, 120);
        playSound('hit', { shakeScreen: false });
        shake('soft');
        push();
    }
    function stageClear() {
        g.phase = 'clear'; g.clearT = 0;
        const stars = 1 + (g.stageDeaths === 0 ? 1 : 0) + (g.stageGhosts >= 4 ? 1 : 0);
        g.stageStars = stars;
        if (!g.daily) {
            const all = store.json(STARS_KEY, {}) || {};
            if ((all[g.level] || 0) < stars) { all[g.level] = stars; store.set(STARS_KEY, JSON.stringify(all)); }
        }
        const bonus = 500 + (g.level - 1) * 150 + stars * 250;
        addScore(bonus);
        g.banner = { text: 'STAGE CLEAR', sub: `+${Math.round(bonus * mult())} BONUS`, stars, t: 0, dur: 2.5 };
        g.echo = null; g.treat = null;
        playSound('clear', { shakeScreen: false });
        push();
    }
    function gameOver() {
        g.phase = 'over';
        if (g.score > g.best) { g.best = g.score; g.newBest = true; store.set(BEST_KEY, g.best); }
        if (g.daily) g.dailyStreak = recordDaily(g.score);
        reportGame(g.newBest ? 'best' : 'lose', { bonus: Math.min(90, (g.level - 1) * 12 + g.ghostsEaten * 2 + Math.floor(g.score / 600)) });
        playSound('lose', { shakeScreen: false });
        push();
    }

    function step(h) {
        const p = g.player;
        const sp = speeds();
        g.lifeT += h;
        g.wantT += h;
        if (g.want >= 0 && g.wantT > 1.1) g.want = -1;
        // timers
        if (g.frightT > 0) {
            g.frightT -= h;
            if (g.frightT <= 0) { g.frightT = 0; for (const gh of g.ghosts) gh.fright = false; }
        } else {
            g.modeT += h;
            const tbl = modeTable();
            if (g.modeT >= tbl[Math.min(g.modeIdx, tbl.length - 1)]) {
                g.modeIdx++; g.modeT = 0;
                for (const gh of g.ghosts) if (gh.state === 'active') gh.dir = opp(gh.dir);
            }
        }
        g.streakT += h;
        if (g.streakT > ECHO_GAP) g.streak = 0;
        // player
        if (!p.moving) {
            const c = modn(Math.round(p.x), COLS), r = Math.round(p.y);
            const d = g.want >= 0 && walkable(c + DX[g.want], r + DY[g.want]) ? g.want : walkable(c + DX[p.dir], r + DY[p.dir]) && g.want < 0 && p.started ? p.dir : -1;
            if (d >= 0) { p.dir = d; p.face = d; p.moving = true; p.started = true; if (d === g.want) g.want = -1; }
        }
        if (p.moving) {
            const v = sp.player * (g.frightT > 0 ? 1.06 : 1) * h;
            p.chomp += v * 2.4;
            advance(p, v, playerCenter);
        }
        if (g.phase !== 'play') return;
        // ghosts
        for (const gh of g.ghosts) updateGhost(gh, h, sp);
        // echo
        if (g.echo) {
            g.echo.t -= h; g.echo.age += h;
            if (g.echo.t <= 0) { burst(PX(g.echo.x), PY(g.echo.y), '#8cdcff', 10, 60); g.echo = null; }
            else {
                for (const gh of g.ghosts) {
                    if (gh.state !== 'active' || gh.fright || gh.dazed > 0) continue;
                    if (Math.hypot(gh.x - g.echo.x, gh.y - g.echo.y) < 0.6) {
                        gh.dazed = 1.3;
                        addScore(150);
                        burst(PX(g.echo.x), PY(g.echo.y), '#8cdcff', 20, 130);
                        popup(PX(g.echo.x), PY(g.echo.y), 'LURED +150', '#8cdcff', true);
                        sfx('pop', 0);
                        g.echo = null;
                        break;
                    }
                }
            }
        }
        // treat
        if (g.treat) {
            g.treat.t -= h; g.treat.age += h;
            const T = g.maze.treatAt;
            if (g.treat.t <= 0) g.treat = null;
            else if (Math.abs(p.x - T.c) < 0.6 && Math.abs(p.y - T.r) < 0.6) {
                const pts = g.treat.pts * (g.mod.treatMult || 1);
                addScore(pts);
                popup(PX(T.c), PY(T.r), `+${Math.round(pts * mult())}`, '#ffe28a', true);
                burst(PX(T.c), PY(T.r), '#ffd23d', 18, 120);
                playSound('coin', { shakeScreen: false });
                g.treat = null;
            }
        }
        // collisions
        for (const gh of g.ghosts) {
            if (gh.state !== 'active') continue;
            let dx = Math.abs(gh.x - p.x);
            if (dx > COLS / 2) dx = COLS - dx;
            if (dx * dx + (gh.y - p.y) ** 2 > 0.6 * 0.6) continue;
            if (gh.fright) {
                gh.fright = false; gh.state = 'eaten';
                const pts = 200 * 2 ** Math.min(g.chain, 3) * (g.mod.ghostMult || 1);
                g.chain++; g.ghostsEaten++; g.stageGhosts++;
                addScore(pts);
                popup(PX(gh.x), PY(gh.y), `${Math.round(pts * mult())}`, '#a9b0ff', true);
                burst(PX(gh.x), PY(gh.y), GHOSTS[gh.i].color, 16, 120);
                playSound('coin', { shakeScreen: false });
                g.freeze = 0.28;
                return;
            }
            if (gh.dazed > 0) continue;
            die();
            return;
        }
    }

    function update(dt) {
        const ph = g.phase;
        g.t += dt;
        if (ph === 'ready') {
            g.readyT += dt;
            if (g.readyT > 1.9) { g.phase = 'play'; push(); }
        } else if (ph === 'play') {
            if (g.freeze > 0) g.freeze -= dt;
            else {
                const n = Math.ceil(dt / (1 / 120));
                for (let i = 0; i < n && g.phase === 'play'; i++) step(dt / n);
            }
            push();
        } else if (ph === 'dying') {
            g.dieT += dt;
            if (g.dieT > 1.5) {
                g.lives--;
                if (g.lives <= 0) gameOver();
                else { resetActors(); g.phase = 'ready'; g.readyT = 0.4; g.banner = { text: g.lives === 1 ? 'LAST LIFE' : 'READY!', t: 0, dur: 1.5 }; push(); }
            }
        } else if (ph === 'clear') {
            g.clearT += dt;
            if (g.clearT > 2.6) { g.level++; loadMaze(g.level); beginStage(); push(); }
        }
        if (ph !== 'pause') {
            for (const f of g.fx) { f.life += dt; f.x += f.vx * dt; f.y += f.vy * dt; f.vx *= 1 - dt * 2.5; f.vy *= 1 - dt * 2.5; }
            if (g.fx.length) g.fx = g.fx.filter((f) => f.life < f.max);
            for (const q of g.popups) q.t += dt;
            if (g.popups.length) g.popups = g.popups.filter((q) => q.t < 0.95);
            if (g.banner) { g.banner.t += dt; if (g.banner.t > g.banner.dur) g.banner = null; }
        }
    }

    // ── render ─────────────────────────────────────────────────
    function drawWrapped(x, draw) {
        draw(PX(x));
        if (x < 0.6) draw(PX(x + COLS));
        else if (x > COLS - 1.6) draw(PX(x - COLS));
    }
    function drawGhost(gh) {
        const r = g.m * 0.43;
        const py = PY(gh.y);
        const target = ANG[gh.dir];
        let d = target - gh.ang;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        gh.ang += d * (1 - Math.pow(0.75, (g.frameDt || 1 / 60) * 60));
        drawWrapped(gh.x, (px) => {
            if (gh.state === 'eaten' || gh.state === 'enter') {
                ctx.globalAlpha = 0.5; blit(g.spr.soft, px, py, r * 2.6, r * 2.6); ctx.globalAlpha = 1;
            } else {
                let sp = g.spr.ghosts[gh.i];
                let pale = 0;
                if (gh.fright) {
                    sp = g.spr.fright;
                    if (g.frightT < 2) pale = 0.5 + 0.5 * Math.sin(g.t * Math.PI * 4);
                }
                const wob = 1 + Math.sin(g.t * 9 + gh.i) * 0.04;
                ctx.save();
                ctx.translate(px, py);
                ctx.rotate(gh.ang);
                ctx.scale(1 / wob, wob);
                ctx.drawImage(sp.cv, -sp.w / 2, -sp.h / 2, sp.w, sp.h);
                if (pale > 0) { ctx.globalAlpha = pale; ctx.drawImage(g.spr.pale.cv, -sp.w / 2, -sp.h / 2, sp.w, sp.h); ctx.globalAlpha = 1; }
                ctx.restore();
            }
            if (gh.fright && gh.state !== 'eaten' && gh.state !== 'enter') {
                ctx.fillStyle = g.frightT < 2 && Math.sin(g.t * Math.PI * 4) > 0 ? '#ff5c8a' : '#ffd6f2';
                ctx.beginPath(); ctx.arc(px - r * 0.32, py - r * 0.15, r * 0.12, 0, Math.PI * 2); ctx.arc(px + r * 0.32, py - r * 0.15, r * 0.12, 0, Math.PI * 2); ctx.fill();
                ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = Math.max(1, r * 0.1); ctx.lineJoin = 'round';
                ctx.beginPath();
                for (let k = 0; k <= 4; k++) ctx.lineTo(px - r * 0.42 + k * r * 0.21, py + r * 0.3 + (k % 2 ? -r * 0.1 : r * 0.06));
                ctx.stroke();
                return;
            }
            const lookX = DX[gh.dir] * r * 0.12, lookY = DY[gh.dir] * r * 0.12;
            ctx.fillStyle = '#ffffff';
            ctx.beginPath(); ctx.ellipse(px - r * 0.36, py - r * 0.12, r * 0.25, r * 0.31, 0, 0, Math.PI * 2); ctx.ellipse(px + r * 0.36, py - r * 0.12, r * 0.25, r * 0.31, 0, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = gh.dazed > 0 ? '#8a8aa8' : '#1b1340';
            ctx.beginPath(); ctx.arc(px - r * 0.36 + lookX, py - r * 0.12 + lookY, r * 0.13, 0, Math.PI * 2); ctx.arc(px + r * 0.36 + lookX, py - r * 0.12 + lookY, r * 0.13, 0, Math.PI * 2); ctx.fill();
            if (gh.dazed > 0) {
                ctx.fillStyle = '#fff6a8';
                for (let k = 0; k < 3; k++) { const a = g.t * 5 + (k * Math.PI * 2) / 3; ctx.beginPath(); ctx.arc(px + Math.cos(a) * r * 0.8, py - r * 0.95 + Math.sin(a) * r * 0.25, r * 0.1, 0, Math.PI * 2); ctx.fill(); }
            }
        });
    }
    function drawHero(p, alpha = 1, dyingK = 0) {
        const pr = g.spr.pr;
        const py = PY(p.y);
        const open = p.moving ? Math.abs(Math.sin(p.chomp)) : 0.15;
        const sq = p.moving ? 0.05 * Math.sin(p.chomp * 2) : 0;
        const horiz = DX[p.face] !== 0;
        drawWrapped(p.x, (px) => {
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.translate(px, py);
            if (dyingK > 0) { ctx.rotate(dyingK * 6); ctx.scale(1 - dyingK, 1 - dyingK); }
            else ctx.scale(horiz ? 1 + sq : 1 - sq, horiz ? 1 - sq : 1 + sq);
            const hs = g.spr.hero;
            ctx.drawImage(hs.cv, -hs.w / 2, -hs.h / 2, hs.w, hs.h);
            const fx = DX[p.face], fy = DY[p.face];
            // eyes look where Glim is going
            const ex = fx * pr * 0.14, ey = fy * pr * 0.1 - pr * 0.18;
            ctx.fillStyle = '#ffffff';
            ctx.beginPath(); ctx.ellipse(ex - pr * 0.3, ey, pr * 0.19, pr * 0.24, 0, 0, Math.PI * 2); ctx.ellipse(ex + pr * 0.3, ey, pr * 0.19, pr * 0.24, 0, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#3a1600';
            ctx.beginPath(); ctx.arc(ex - pr * 0.3 + fx * pr * 0.07, ey + fy * pr * 0.07, pr * 0.11, 0, Math.PI * 2); ctx.arc(ex + pr * 0.3 + fx * pr * 0.07, ey + fy * pr * 0.07, pr * 0.11, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = 'rgba(255,255,255,0.9)';
            ctx.beginPath(); ctx.arc(ex - pr * 0.34, ey - pr * 0.08, pr * 0.045, 0, Math.PI * 2); ctx.arc(ex + pr * 0.26, ey - pr * 0.08, pr * 0.045, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = 'rgba(255,110,120,0.45)';
            ctx.beginPath(); ctx.ellipse(-pr * 0.55, pr * 0.15, pr * 0.14, pr * 0.08, 0, 0, Math.PI * 2); ctx.ellipse(pr * 0.55, pr * 0.15, pr * 0.14, pr * 0.08, 0, 0, Math.PI * 2); ctx.fill();
            // round "munch" mouth that opens as Glim eats
            ctx.fillStyle = '#5a1d00';
            ctx.beginPath(); ctx.ellipse(fx * pr * 0.18, pr * 0.36 + fy * pr * 0.06, pr * (0.16 + open * 0.08), pr * (0.05 + open * 0.17), 0, 0, Math.PI * 2); ctx.fill();
            if (open > 0.4) { ctx.fillStyle = '#ff6a7a'; ctx.beginPath(); ctx.ellipse(fx * pr * 0.18, pr * 0.36 + fy * pr * 0.06 + pr * open * 0.08, pr * 0.1, pr * 0.05 * open, 0, 0, Math.PI * 2); ctx.fill(); }
            ctx.restore();
        });
    }
    function drawStars(cx, cy, n, size, t) {
        for (let i = 0; i < 3; i++) {
            const x0 = cx + (i - 1) * size * 2.3;
            const k = clamp((t - 0.35 - i * 0.22) / 0.25, 0, 1);
            const on = i < n && k > 0;
            const sc = on ? (k < 1 ? 0.6 + k * 0.6 : 1.08 - Math.min(0.08, (t - 0.6 - i * 0.22) * 0.3)) : 1;
            ctx.save(); ctx.translate(x0, cy); ctx.scale(sc, sc);
            ctx.beginPath();
            for (let j = 0; j < 10; j++) { const a = -Math.PI / 2 + (j * Math.PI) / 5; const rr = j % 2 ? size * 0.45 : size; ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
            ctx.closePath();
            ctx.fillStyle = on ? '#ffd23d' : 'rgba(255,255,255,0.15)'; ctx.fill();
            ctx.strokeStyle = on ? '#fff3b0' : 'rgba(255,255,255,0.3)'; ctx.lineWidth = 1.2; ctx.stroke();
            ctx.restore();
        }
    }
    function render() {
        if (!g.maze) return;
        if (g.mazeDirty) drawMaze();
        if (g.dotsDirty) drawDots();
        const { m, cssW, cssH } = g;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(g.mazeLayer, 0, 0);
        if (g.phase === 'clear') {
            ctx.globalCompositeOperation = 'lighter';
            ctx.globalAlpha = 0.18 + 0.18 * Math.sin(g.clearT * Math.PI * 1.6);
            ctx.drawImage(g.mazeLayer, 0, 0);
            ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
        }
        ctx.drawImage(g.dotsLayer, 0, 0);
        ctx.setTransform(g.dpr, 0, 0, g.dpr, 0, 0);
        // power orbs breathe
        const cells = g.maze.cells;
        const ob = 1 + Math.sin(g.t * 5) * 0.12;
        for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (cells[r][c] === 'o') blit(g.spr.orb, PX(c), PY(r), g.spr.orb.w * ob, g.spr.orb.h * ob);
        // treat
        if (g.treat) {
            const T = g.maze.treatAt, tr = g.treat;
            const pop = tr.age < 0.3 ? 0.4 + (tr.age / 0.3) * 0.75 : 1.15 - Math.min(0.15, (tr.age - 0.3) * 0.6);
            const fade = tr.t < 2 ? 0.55 + 0.45 * Math.cos(tr.t * Math.PI * 2) : 1;
            ctx.globalAlpha = fade;
            const sp = g.spr.treats[tr.key];
            blit(sp, PX(T.c), PY(T.r) + Math.sin(g.t * 3) * m * 0.06, sp.w * pop, sp.h * pop);
            ctx.globalAlpha = 1;
        }
        // echo decoy
        if (g.echo) {
            const e = g.echo;
            const a = Math.min(1, e.age * 4) * (e.t < 1 ? e.t : 1);
            ctx.globalAlpha = a * (0.6 + 0.25 * Math.sin(g.t * 8));
            ctx.globalCompositeOperation = 'lighter';
            blit(g.spr.echoGlow, PX(e.x), PY(e.y));
            ctx.globalCompositeOperation = 'source-over';
            ctx.globalAlpha = a * 0.55;
            blit(g.spr.hero, PX(e.x), PY(e.y));
            ctx.strokeStyle = '#8cdcff'; ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.arc(PX(e.x), PY(e.y), m * (0.55 + ((g.t * 1.4) % 1) * 0.6), 0, Math.PI * 2);
            ctx.globalAlpha = a * (1 - ((g.t * 1.4) % 1)); ctx.stroke();
            ctx.globalAlpha = 1;
        }
        if (g.phase !== 'start' || g.player) {
            for (const gh of g.ghosts) if (!(g.phase === 'dying' && g.dieT > 0.35)) drawGhost(gh);
            const p = g.player;
            if (p) {
                if (g.phase === 'dying') drawHero(p, 1 - Math.max(0, (g.dieT - 0.9) / 0.6), Math.min(1, g.dieT / 1.1));
                else if (g.phase !== 'over') drawHero(p);
            }
        }
        // particles
        for (const f of g.fx) {
            ctx.globalAlpha = 1 - f.life / f.max;
            ctx.fillStyle = f.color;
            ctx.fillRect(f.x - f.size / 2, f.y - f.size / 2, f.size, f.size);
        }
        ctx.globalAlpha = 1;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
        for (const q of g.popups) {
            const k = q.t / 0.95;
            const pop = k < 0.15 ? 0.6 + (k / 0.15) * 0.55 : k < 0.3 ? 1.15 - ((k - 0.15) / 0.15) * 0.15 : 1;
            ctx.globalAlpha = 1 - k * k;
            ctx.font = `900 ${Math.round((q.big ? 13 : 11) * pop)}px Outfit, system-ui, sans-serif`;
            ctx.strokeStyle = 'rgba(5,6,20,0.9)'; ctx.lineWidth = 3.5;
            ctx.strokeText(q.text, q.x, q.y - k * 18);
            ctx.fillStyle = q.color; ctx.fillText(q.text, q.x, q.y - k * 18);
        }
        ctx.globalAlpha = 1;
        // banners
        if (g.banner) {
            const b = g.banner, bt = b.t;
            const cy = b.stars ? cssH * 0.42 : PY(g.maze.hr + 2.6);
            ctx.globalAlpha = bt < 0.18 ? bt / 0.18 : bt > b.dur - 0.3 ? Math.max(0, (b.dur - bt) / 0.3) : 1;
            if (b.goals || b.stars) {
                ctx.fillStyle = 'rgba(4,6,20,0.78)';
                rr(ctx, cssW * 0.1, cy - m * 1.9, cssW * 0.8, b.stars ? m * 5 : m * 4.1, m * 0.8); ctx.fill();
                ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = 1; ctx.stroke();
            }
            const sc = bt < 0.25 ? 0.7 + (bt / 0.25) * 0.42 : bt < 0.4 ? 1.12 - ((bt - 0.25) / 0.15) * 0.12 : 1;
            ctx.save(); ctx.translate(cssW / 2, cy - (b.goals || b.stars ? m * 0.7 : 0)); ctx.scale(sc, sc);
            ctx.font = `900 ${Math.round(m * 1.35)}px Outfit, system-ui, sans-serif`;
            ctx.strokeStyle = 'rgba(5,6,20,0.9)'; ctx.lineWidth = 5; ctx.strokeText(b.text, 0, 0, (cssW - 24) / sc);
            ctx.fillStyle = b.text === 'LAST LIFE' ? '#ff9db0' : '#fff4c2'; ctx.fillText(b.text, 0, 0, (cssW - 24) / sc);
            ctx.restore();
            if (b.sub) { ctx.font = `800 ${Math.max(11, Math.round(m * 0.68))}px Outfit, system-ui, sans-serif`; ctx.fillStyle = g.maze.theme.core; ctx.fillText(b.sub, cssW / 2, cy + m * 0.35, cssW - 24); }
            if (b.goals) {
                ctx.font = `700 ${Math.max(11, Math.round(m * 0.6))}px Outfit, system-ui, sans-serif`;
                ctx.fillStyle = '#ffd86b';
                ctx.fillText('★ clear   ★ no miss   ★ 4 ghosts', cssW / 2, cy + m * 1.35, cssW - 24);
            }
            if (b.stars) drawStars(cssW / 2, cy + m * 1.75, b.stars, m * 0.62, bt);
            ctx.globalAlpha = 1;
        }
    }

    function frame(t) {
        raf = requestAnimationFrame(frame);
        const dt = last ? Math.min(0.05, (t - last) / 1000) : 1 / 60;
        last = t;
        g.frameDt = dt;
        if (g.phase === 'pause' && !g.dirty) return;
        g.dirty = false;
        if (g.phase === 'start' || g.phase === 'over') {
            g.t += dt;
            for (const gh of g.ghosts) if (gh.state === 'house') gh.y = g.maze.hr + Math.sin(g.t * 4 + gh.i * 1.7) * 0.22;
        } else update(dt);
        render();
    }

    const KEYMAP = { ArrowUp: 0, w: 0, W: 0, ArrowLeft: 1, a: 1, A: 1, ArrowDown: 2, s: 2, S: 2, ArrowRight: 3, d: 3, D: 3 };
    const api = {
        resize(aw, ah) {
            if (Math.abs(aw - g.availW) < 1 && Math.abs(ah - g.availH) < 1 && g.mazeLayer) return;
            g.availW = aw; g.availH = ah;
            fit();
        },
        start(daily) { last = 0; newGame(daily); },
        pause() { if (g.phase === 'play' || g.phase === 'ready' || g.phase === 'clear' || g.phase === 'dying') { g.resumeTo = g.phase; g.phase = 'pause'; g.dirty = true; drag = null; push(); } },
        resume() { if (g.phase === 'pause') { g.phase = g.resumeTo || 'play'; last = 0; push(); } },
        togglePause() { if (g.phase === 'pause') api.resume(); else api.pause(); },
        key(e) {
            const d = KEYMAP[e.key];
            if (d !== undefined) { e.preventDefault(); setWant(d); return; }
            if (e.key === 'p' || e.key === 'Escape') api.togglePause();
        },
        pointerDown(e) {
            if (e.target.closest?.('button')) return;
            drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
        },
        pointerMove(e) {
            if (!drag || drag.id !== e.pointerId) return;
            const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
            if (Math.max(Math.abs(dx), Math.abs(dy)) < 14) return;
            setWant(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 3 : 1) : (dy > 0 ? 2 : 0));
            drag.x = e.clientX; drag.y = e.clientY; // re-anchor: keep swiping without lifting
        },
        pointerUp() { drag = null; },
        destroy() { cancelAnimationFrame(raf); },
    };
    loadMaze(1);
    resetActors();
    fit();
    push();
    raf = requestAnimationFrame(frame);
    return api;
}

function HudTile({ label, children, value, accent = 'text-amber-200' }) {
    return (
        <div className="flex-1 min-w-0 rounded-xl px-2.5 py-1.5 bg-black/35 border border-indigo-300/20" style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,.07)' }}>
            <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-white/50 leading-none">{label}</div>
            <motion.div key={value} initial={{ scale: value === undefined ? 1 : 1.2 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 18 }}
                className={`origin-left font-display font-black text-[18px] leading-tight tabular-nums truncate ${accent}`}>{children ?? value}</motion.div>
        </div>
    );
}

function CountUp({ value }) {
    const ref = useRef(null);
    useEffect(() => {
        const el = ref.current;
        if (!el) return undefined;
        let raf = 0;
        const t0 = performance.now();
        const tick = (t) => {
            const k = Math.min(1, (t - t0) / 700);
            el.textContent = Math.round(value * (1 - Math.pow(1 - k, 3))).toLocaleString('en-IN');
            if (k < 1) raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [value]);
    return <span ref={ref}>0</span>;
}

const CTA = 'rounded-2xl font-display text-lg font-black text-[#2a1500] bg-gradient-to-b from-[#fff0a0] to-[#ffb020] shadow-[0_4px_0_#9a5a00] active:translate-y-[2px] active:shadow-[0_2px_0_#9a5a00] flex items-center justify-center gap-1.5';
const CTA2 = 'rounded-2xl font-display font-black text-white bg-gradient-to-b from-[#8f7bff] to-[#4b3bd6] shadow-[0_4px_0_#2a1f80] active:translate-y-[2px] active:shadow-[0_2px_0_#2a1f80] flex items-center justify-center gap-1.5';

function EndCard({ open, ui, onHome, onAgain }) {
    const stats = [['STAGE', ui.level], ['DOTS', ui.totalDots], ['GHOSTS', ui.ghostsEaten]];
    return (
        <AnimatePresence>
            {open && (
                <motion.div key="end" className="fixed inset-0 z-[80] grid place-items-center px-6 bg-[#030512]/75" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    <motion.div initial={{ scale: 0.8, y: 24 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 18 }}
                        className="w-full max-w-[320px] rounded-[26px] p-[2px] shadow-2xl" style={{ background: 'linear-gradient(180deg,#ffd84a,#7a6cff 50%,#3de0ff)' }}>
                        <div className="relative overflow-hidden rounded-[24px] px-5 py-6 text-center" style={{ background: 'linear-gradient(180deg,#1d1f52,#080a24)' }}>
                            <div className="pointer-events-none absolute -top-20 left-1/2 h-44 w-72 -translate-x-1/2 rounded-full" style={{ background: 'radial-gradient(closest-side, rgba(255,216,74,0.22), transparent)' }} />
                            {ui.newBest ? (
                                <motion.div initial={{ scale: 0, rotate: -12 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 12, delay: 0.25 }}
                                    className="relative mx-auto inline-flex items-center gap-1.5 rounded-full bg-gradient-to-b from-yellow-200 to-amber-400 px-3 py-1 text-[11px] font-black tracking-[0.2em] text-amber-950 shadow-[0_4px_14px_rgba(251,191,36,0.45)]">
                                    <Crown size={13} /> NEW BEST
                                </motion.div>
                            ) : <div className="relative text-[11px] font-black tracking-[0.35em] text-indigo-200/70">GAME OVER</div>}
                            <div className="relative mt-2 font-display text-6xl font-black tabular-nums leading-none text-white" style={{ textShadow: '0 4px 0 rgba(0,0,0,.35), 0 0 24px rgba(255,216,74,.4)' }}><CountUp value={ui.score} /></div>
                            <div className="relative mt-3 flex items-center justify-center gap-1.5 text-sm font-bold text-amber-200"><Crown size={16} className="fill-amber-300 text-amber-400" /> Best {ui.best.toLocaleString('en-IN')}</div>
                            {ui.daily && <div className="relative mt-1.5 flex items-center justify-center gap-1 text-[12px] font-bold text-orange-200"><Flame size={14} className="text-orange-400" /> Daily streak {ui.dailyStreak}</div>}
                            <div className="relative mt-4 grid grid-cols-3 gap-2">
                                {stats.map(([k, v]) => (
                                    <div key={k} className="rounded-xl bg-black/30 border border-white/10 py-1.5">
                                        <div className="text-[10px] font-black tracking-[0.18em] text-white/50">{k}</div>
                                        <div className="font-display text-base font-black text-amber-200">{v}</div>
                                    </div>
                                ))}
                            </div>
                            <div className="relative mt-5 flex gap-2">
                                <button onClick={onHome} className="flex-1 min-h-[48px] rounded-2xl font-black bg-white/10 border border-white/15 flex items-center justify-center gap-1.5"><HomeIcon size={17} /> Home</button>
                                <button onClick={onAgain} className={`flex-[1.5] min-h-[48px] ${CTA}`}><RotateCcw size={18} /> Play again</button>
                            </div>
                        </div>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
}

function HowTo({ open, onPlay }) {
    const lines = [
        ['Swipe anywhere to steer', 'your turn waits until the corridor opens'],
        ['Munch every glow dot', 'a power orb lets you chase the ghost-lights back'],
        ['Glow Echo', `eat ${ECHO_AT} dots without stopping to drop a decoy that lures them all`],
    ];
    return (
        <AnimatePresence>
            {open && (
                <motion.div key="howto" className="fixed inset-0 z-[85] grid place-items-center px-6 bg-[#030512]/75" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    <motion.div initial={{ scale: 0.85, y: 20 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 20 }}
                        className="w-full max-w-[320px] rounded-[24px] p-[2px]" style={{ background: 'linear-gradient(160deg,#ffd84a,#3b2f8a 50%,#3de0ff)' }}>
                        <div className="rounded-[22px] px-5 py-5" style={{ background: 'linear-gradient(180deg,#1d1f52,#080a24)' }}>
                            <div className="text-[11px] font-black tracking-[0.35em] text-amber-200/80 text-center">HOW TO PLAY</div>
                            <div className="mt-1 font-display text-2xl font-extrabold text-center">Glow Maze</div>
                            <div className="mt-4 space-y-2.5">
                                {lines.map(([a, b], i) => (
                                    <div key={a} className="flex items-start gap-3">
                                        <span className="shrink-0 w-7 h-7 rounded-full grid place-items-center font-black text-sm text-[#1a1030]" style={{ background: i === 2 ? 'linear-gradient(180deg,#d6f4ff,#5cc8ff)' : 'linear-gradient(180deg,#fff3b0,#ffc93d)' }}>{i === 2 ? <Sparkles size={15} /> : i + 1}</span>
                                        <div className="min-w-0">
                                            <div className="font-bold text-[14px] leading-tight">{a}</div>
                                            <div className="text-[12px] text-white/60 leading-snug">{b}</div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                            <div className="mt-4 grid grid-cols-4 gap-1">
                                {GHOSTS.map((G) => (
                                    <div key={G.name} className="flex flex-col items-center">
                                        <span className="w-4 h-4 rounded-full" style={{ background: G.color, boxShadow: `0 0 10px ${G.color}` }} />
                                        <span className="mt-0.5 text-[11px] font-bold leading-none">{G.name}</span>
                                        <span className="text-[10px] text-white/50 leading-tight text-center">{G.role}</span>
                                    </div>
                                ))}
                            </div>
                            <button onClick={onPlay} className={`mt-5 w-full min-h-[48px] ${CTA}`}><Play size={18} fill="currentColor" /> Play</button>
                        </div>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
}

export default function GlowMaze() {
    const navigate = useNavigate();
    const canvasRef = useRef(null);
    const slotRef = useRef(null);
    const engRef = useRef(null);
    const [ui, setUi] = useState(() => ({
        phase: 'start', score: 0, best: Number(store.get(BEST_KEY, 0)) || 0, level: 1, lives: 3, newBest: false,
        dotsLeft: 0, dotsTotal: 0, echo: 0, echoOn: false, ghostsEaten: 0, totalDots: 0, daily: false, dailyStreak: 0, maze: 'Halo', echoes: 0,
    }));
    const [howto, setHowto] = useState(() => store.get(SEEN_KEY, '0') !== '1');
    const [daily] = useState(() => ({ mod: todaysMod(), ...dailyInfo() }));
    const [stars] = useState(() => Object.values(store.json(STARS_KEY, {}) || {}).reduce((a, b) => a + (Number(b) || 0), 0));

    useEffect(() => {
        const eng = createMazeEngine(canvasRef.current, setUi);
        engRef.current = eng;
        const onVis = () => { if (document.hidden) eng.pause(); };
        const onKey = (e) => eng.key(e);
        const ro = new ResizeObserver(() => { const s = slotRef.current; if (s) eng.resize(s.clientWidth, s.clientHeight); });
        if (slotRef.current) ro.observe(slotRef.current);
        document.addEventListener('visibilitychange', onVis);
        window.addEventListener('blur', onVis);
        window.addEventListener('keydown', onKey);
        return () => {
            ro.disconnect();
            document.removeEventListener('visibilitychange', onVis);
            window.removeEventListener('blur', onVis);
            window.removeEventListener('keydown', onKey);
            eng.destroy();
            engRef.current = null;
        };
    }, []);

    const eng = () => engRef.current;
    const canPause = ['play', 'ready', 'clear', 'dying', 'pause'].includes(ui.phase);
    const btnSub = 'flex-1 min-h-[44px] py-2 rounded-xl bg-white/10 border border-white/15 font-bold text-xs flex items-center justify-center gap-1 active:scale-95';
    const openHelp = () => { eng()?.pause(); setHowto(true); };
    const playFromHelp = () => {
        store.set(SEEN_KEY, '1');
        setHowto(false);
        const e = eng();
        if (!e) return;
        if (ui.phase === 'pause') e.resume(); else if (ui.phase === 'start' || ui.phase === 'over') e.start(false);
    };
    const firstRun = store.get(SEEN_KEY, '0') !== '1' || ui.level === 1;

    return (
        <div className="fixed inset-0 flex flex-col overflow-hidden select-none text-white bg-[radial-gradient(ellipse_at_top,#26236b_0%,#0f1035_50%,#04040f_100%)]"
            style={{ touchAction: 'none' }}
            onPointerDown={(e) => eng()?.pointerDown(e)} onPointerMove={(e) => eng()?.pointerMove(e)}
            onPointerUp={() => eng()?.pointerUp()} onPointerCancel={() => eng()?.pointerUp()}>
            <style>{`
                .gm-orb { position: absolute; border-radius: 9999px; will-change: transform; pointer-events: none; }
                @keyframes gm-drift1 { from { transform: translate3d(-6vw, -3vh, 0) scale(1); } to { transform: translate3d(8vw, 5vh, 0) scale(1.12); } }
                @keyframes gm-drift2 { from { transform: translate3d(6vw, 4vh, 0) scale(1.08); } to { transform: translate3d(-7vw, -5vh, 0) scale(0.95); } }
                .gm-orb1 { width: 90vmax; height: 90vmax; left: -45vmax; top: -45vmax; background: radial-gradient(closest-side, rgba(255,216,74,0.10), transparent); animation: gm-drift1 18s ease-in-out infinite alternate; }
                .gm-orb2 { width: 80vmax; height: 80vmax; right: -45vmax; bottom: -40vmax; background: radial-gradient(closest-side, rgba(110,90,255,0.16), transparent); animation: gm-drift2 22s ease-in-out infinite alternate; }
                @keyframes gm-swipe { 0% { transform: translateX(-14px); opacity: 0; } 25% { opacity: 1; } 75% { opacity: 1; } 100% { transform: translateX(14px); opacity: 0; } }
                .gm-swipe { animation: gm-swipe 1.6s ease-in-out infinite; }
            `}</style>
            <div className="gm-orb gm-orb1" />
            <div className="gm-orb gm-orb2" />

            <header className="relative shrink-0 flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2">
                <button onClick={() => navigate('/')} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Back"><ArrowLeft size={20} /></button>
                <div className="flex-1 min-w-0">
                    <div className="font-display font-extrabold text-lg leading-tight truncate">Glow Maze</div>
                    <div className="text-[10px] font-bold uppercase tracking-[0.25em] text-amber-200/70 truncate">{ui.daily ? `Daily · ${daily.mod.name}` : `Stage ${ui.level} · ${ui.maze}`}</div>
                </div>
                <button onClick={openHelp} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="How to play"><HelpCircle size={20} /></button>
                <button onClick={() => eng()?.togglePause()} disabled={!canPause}
                    className="p-2.5 rounded-xl bg-white/10 border border-white/15 disabled:opacity-30" aria-label={ui.phase === 'pause' ? 'Resume' : 'Pause'}>
                    {ui.phase === 'pause' ? <Play size={20} /> : <Pause size={20} />}
                </button>
            </header>

            <div className="relative shrink-0 flex gap-1.5 px-3 pb-1.5">
                <HudTile label="Score" value={ui.score} />
                <HudTile label="Best" value={ui.best} accent="text-indigo-200" />
                <HudTile label="Lives">
                    <span className="flex items-center gap-1 h-[27px]">
                        {Array.from({ length: Math.max(0, ui.lives) }).map((_, i) => (
                            <span key={i} className="w-3.5 h-3.5 rounded-full shrink-0" style={{ background: 'radial-gradient(circle at 35% 30%, #fffbe3, #ffd84a 45%, #ff8f1f)', boxShadow: '0 0 6px rgba(255,200,60,.7)' }} />
                        ))}
                    </span>
                </HudTile>
            </div>
            <div className="relative shrink-0 flex items-center gap-2 px-3 pb-2">
                <div className="shrink-0 rounded-lg bg-black/35 border border-white/10 px-2 py-1 font-display text-[12px] font-black tabular-nums text-amber-100">
                    DOTS {Math.max(0, ui.dotsTotal - ui.dotsLeft)}/{ui.dotsTotal}
                </div>
                <div className="flex-1 min-w-0 flex items-center gap-1.5">
                    <Sparkles size={14} className={ui.echoOn ? 'text-sky-300' : 'text-sky-300/50'} />
                    <div className="relative flex-1 h-2.5 rounded-full bg-black/40 border border-white/10 overflow-hidden">
                        <div className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-150"
                            style={{ width: `${Math.round(ui.echo * 100)}%`, background: ui.echoOn ? 'linear-gradient(90deg,#8cdcff,#ffffff)' : 'linear-gradient(90deg,#3d7bff,#8cdcff)', boxShadow: ui.echo > 0.7 ? '0 0 8px #8cdcff' : 'none' }} />
                    </div>
                    <span className="shrink-0 text-[11px] font-bold text-sky-200/80">{ui.echoOn ? 'ECHO!' : 'Echo'}</span>
                </div>
            </div>

            <div className="relative flex-1 min-h-0 w-full flex flex-col items-center px-2.5 pb-[max(env(safe-area-inset-bottom),8px)]">
                <div ref={slotRef} className="relative flex-1 min-h-0 w-full max-w-[520px]">
                    <div className="absolute inset-0 flex items-center justify-center">
                        <div className="relative rounded-[14px] overflow-hidden" style={{ boxShadow: '0 0 0 1.5px rgba(140,160,255,.25), 0 0 30px rgba(90,110,255,.25), 0 18px 40px -16px rgba(0,0,0,.9)' }}>
                            <canvas ref={canvasRef} className="block" />
                            <div className="absolute inset-0 pointer-events-none" style={{ background: 'radial-gradient(ellipse at center, rgba(0,0,0,0) 60%, rgba(0,0,0,0.35) 100%), linear-gradient(160deg, rgba(255,255,255,0.06) 0%, rgba(255,255,255,0) 28%)' }} />
                            <AnimatePresence>
                                {(ui.phase === 'start' || ui.phase === 'pause') && (
                                    <motion.div key={ui.phase} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}
                                        className="absolute inset-0 overflow-y-auto no-scrollbar flex p-2 bg-black/50">
                                        <motion.div initial={{ scale: 0.9, y: 10 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 320, damping: 20 }}
                                            className="m-auto w-full max-w-[272px] p-3.5 text-center rounded-2xl bg-[#0b0c2a]/92 border border-amber-200/25 shadow-[0_0_30px_rgba(255,216,74,0.18)]">
                                            {ui.phase === 'start' && (<>
                                                <div className="font-display font-black uppercase text-[28px] leading-none tracking-[0.06em] text-transparent bg-clip-text bg-gradient-to-b from-white via-amber-100 to-amber-400">Glow Maze</div>
                                                <div className="text-[10px] font-bold uppercase tracking-[0.3em] mt-1.5 text-white/50">Munch · dodge · turn the tables</div>
                                                <div className="mt-2 flex items-center justify-center gap-3 text-xs font-bold">
                                                    <span className="flex items-center gap-1 text-amber-200/90"><Crown size={13} /> BEST {ui.best.toLocaleString('en-IN')}</span>
                                                    <span className="flex items-center gap-1 text-yellow-200/90"><Star size={13} className="fill-yellow-300 text-yellow-300" /> {stars}</span>
                                                </div>
                                                <button onClick={() => eng()?.start(false)} className={`mt-3 w-full min-h-[48px] ${CTA}`}><Play size={16} fill="currentColor" />Play</button>
                                                <button onClick={() => eng()?.start(true)} className={`mt-2 w-full min-h-[48px] px-3 ${CTA2} text-left`}>
                                                    <CalendarDays size={18} className="shrink-0" />
                                                    <span className="flex-1 min-w-0">
                                                        <span className="block text-[14px] leading-tight">Daily · {daily.mod.name}</span>
                                                        <span className="block text-[11px] font-bold text-white/70 leading-tight">{daily.mod.desc}</span>
                                                    </span>
                                                    {daily.streak > 0 && <span className="shrink-0 flex items-center text-[12px] text-orange-200"><Flame size={13} className="text-orange-300" />{daily.streak}</span>}
                                                </button>
                                            </>)}
                                            {ui.phase === 'pause' && (<>
                                                <div className="font-display font-black text-[22px] uppercase tracking-[0.15em] text-amber-100">Paused</div>
                                                <div className="text-[11px] font-bold mt-0.5 text-white/60">SCORE {ui.score.toLocaleString('en-IN')} · STAGE {ui.level}</div>
                                                <button onClick={() => eng()?.resume()} className={`mt-2.5 w-full min-h-[46px] ${CTA}`}><Play size={15} fill="currentColor" />Resume</button>
                                                <div className="mt-2 flex gap-1.5">
                                                    <button onClick={() => eng()?.start(ui.daily)} className={btnSub}><RotateCcw size={13} />Restart</button>
                                                    <button onClick={() => navigate('/')} className={btnSub}><HomeIcon size={13} />Home</button>
                                                </div>
                                            </>)}
                                        </motion.div>
                                    </motion.div>
                                )}
                            </AnimatePresence>
                        </div>
                    </div>
                </div>
                <div className="shrink-0 h-7 flex items-center justify-center gap-2 text-[11px] font-bold text-indigo-200/60">
                    {firstRun && (ui.phase === 'ready' || ui.phase === 'play') && ui.totalDots < 30
                        ? <><span className="gm-swipe inline-block text-base">👆</span><span className="text-amber-100/90">Swipe anywhere to move</span></>
                        : <span>Swipe to steer · {ECHO_AT} dots in a row = Echo decoy</span>}
                </div>
            </div>

            <EndCard open={ui.phase === 'over' && !howto} ui={ui} onHome={() => navigate('/')} onAgain={() => eng()?.start(ui.daily)} />
            <HowTo open={howto} onPlay={playFromHelp} />
        </div>
    );
}
