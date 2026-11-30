import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Pause, Play, RotateCcw, Home, Crown, HelpCircle, Lock, ChevronLeft, ChevronRight, ArrowUp, LayoutGrid, Star } from 'lucide-react';
import { playSound, shake } from '../utils/audio';
import { reportGame } from '../utils/rewards';

// ── Pixel Run ─────────────────────────────────────────────────────
// Side-scrolling pixel platformer. Run, jump, stomp critters, grab coins,
// touch checkpoints and reach the goal flag. 8 levels in 4 worlds.
// Twist: BITLET BUDDY — each level hides one caged Bitlet. Free it and it
// flutters after you; it saves you once (from a hit or a fall) and, if it is
// still with you at the flag, earns the level's third star.
const T = 16;
const ROWS = 18;
const LH = ROWS * T;
const BEST_KEY = 'sv_pixelrun_best';
const SEEN_KEY = 'sv_seen_pixelrun';
const PROG_KEY = 'sv_pixelrun_progress';
const HW = 10;           // hero hitbox
const HH = 14;
const STEP = 1 / 120;    // fixed physics tick
// jump feel (px, s): ~4.4 tiles full jump, ~1.4 tile tap hop
const RUN_MAX = 102;
const ACC_GROUND = 1500;
const DEC_GROUND = 1800;
const ACC_AIR = 1000;
const DEC_AIR = 520;
const JUMP_V = 372;
const G_RISE = 1034;
const G_FALL = 1860;
const APEX_V = 150;
const MAX_FALL = 350;
const JUMP_CUT = 0.45;
const COYOTE = 0.1;
const BUFFER = 0.12;
const SPRING_V = 560;
const MAX_HEARTS = 3;

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mod = (a, n) => ((a % n) + n) % n;
const easeOutBack = (t) => { const c = 1.9; const u = t - 1; return 1 + (c + 1) * u * u * u + c * u * u; };
const loadNum = (k) => { try { return parseInt(localStorage.getItem(k) || '0', 10) || 0; } catch { return 0; } };
const saveNum = (k, v) => { try { localStorage.setItem(k, String(v)); } catch { /* storage blocked */ } };
const loadSeen = () => { try { return localStorage.getItem(SEEN_KEY) === '1'; } catch { return true; } };
const saveSeen = () => { try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* storage blocked */ } };
function seeded(seed) {
    let s = seed >>> 0;
    return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
function compact(arr, keep) {
    let j = 0;
    for (let i = 0; i < arr.length; i++) { const p = arr[i]; if (keep(p)) arr[j++] = p; }
    arr.length = j;
}

// ── themes ───────────────────────────────────────────────────────
const THEMES = {
    meadow: { name: 'Sunny Meadow', sky: ['#4aa8f5', '#8fd0ff', '#d6f3ff'], far: '#9ad3d8', farDk: '#7bb9c4', near: '#5cbf7a', nearDk: '#3f9e5e', grass: '#5fd35a', grassHi: '#b2f27c', grassDk: '#2f9440', dirt: '#a86a3a', dirtDk: '#7a4520', dirtHi: '#c98a52', brick: '#e0893a', brickDk: '#9c4f1e', brickHi: '#ffc07a', deco: ['#ffffff', '#ffd84a', '#ff8ab0'], flag: '#ff5a5a', ui: '#22c55e' },
    canyon: { name: 'Sunset Canyon', sky: ['#5b48b0', '#d77a9a', '#ffc48a'], far: '#c27c86', farDk: '#a3606e', near: '#b0584a', nearDk: '#8c3f36', grass: '#f0b04a', grassHi: '#ffe08a', grassDk: '#b5702a', dirt: '#c0583a', dirtDk: '#8a3424', dirtHi: '#e07a52', brick: '#e8b060', brickDk: '#a86a2a', brickHi: '#fff0b0', deco: ['#7fd16a', '#fff0a0', '#ff7a5a'], flag: '#3ad0ff', ui: '#f97316' },
    frost: { name: 'Frost Peaks', sky: ['#5f9fe8', '#a8d4ff', '#eef8ff'], far: '#c8dcf5', farDk: '#a8c2e6', near: '#8fb4e2', nearDk: '#6f94c6', grass: '#f4fbff', grassHi: '#ffffff', grassDk: '#b8d4ee', dirt: '#5f86b8', dirtDk: '#3f5f8f', dirtHi: '#86aad6', brick: '#8edcff', brickDk: '#3e9ac6', brickHi: '#e6fbff', deco: ['#ffffff', '#bfe8ff', '#7fd0ff'], flag: '#ff4f8a', ui: '#38bdf8' },
    grove: { name: 'Glow Grove', sky: ['#0b0f38', '#22206a', '#45307e'], far: '#2a2a6a', farDk: '#20205a', near: '#1f3c62', nearDk: '#16304f', grass: '#3be0b0', grassHi: '#b0ffe6', grassDk: '#1a9078', dirt: '#3a2a5a', dirtDk: '#24183c', dirtHi: '#5a4280', brick: '#7b5cd6', brickDk: '#46309a', brickHi: '#c0a8ff', deco: ['#7dfff0', '#ffd0ff', '#fff48a'], flag: '#ffd23d', ui: '#a855f7', stars: true },
};

// ── level chunks (top→bottom, bottom row = row 17) ─────────────────
// # ground  B brick  = one-way plank  ^ spikes  o coin  g mossy  b buzzlet  r thornle
// S spring  C checkpoint  F goal flag  K caged Bitlet  P start  m/v moving platform (centre tile)
const CHUNKS = {
    start: ['...........', '..P........', '###########', '###########'],
    flat: ['....ooo.....', '............', '............', '############', '############'],
    hill: ['......ooo......', '...............', '.....#####.....', '...#########...', '###############', '###############'],
    gap2: ['.....oo.....', '............', '............', '####..######', '####..######'],
    gap3: ['.....ooo.....', '....o...o....', '.............', '####...######', '####...######'],
    spikes: ['.....ooo.....', '.............', '.............', '.....^^^.....', '#############', '#############'],
    walker: ['..............', '..............', '.........g....', '##############', '##############'],
    walker2: ['.....ooooo........', '..................', '....BBBBBBB.......', '..................', '..........g...g...', '##################', '##################'],
    blocks: ['.....ooo......', '..............', '....BBBBB.....', '..............', '..........g...', '##############', '##############'],
    stairsGap: ['......oo......', '..............', '....B....B....', '...BB....BB...', '..BBB....BBB..', '#####....#####', '#####....#####'],
    pitPlanks: ['......oo......', '..............', '.....====.....', '..............', '..............', '###........###', '###........###'],
    springUp: ['....ooooo......', '...............', '...=======.....', '...............', '...............', '...............', '...............', '...............', '.S.............', '###############', '###############'],
    buddyHigh: ['.......K.......', '.....BBBBB.....', '...............', '...............', '.BBB.......o...', '...........o...', '...........o...', '###############', '###############'],
    buddySpring: ['.......K.......', '.....====......', '...............', '...............', '...............', '...............', '...............', '...............', '...S...........', '###############', '###############'],
    checkpoint: ['..........', '....C.....', '##########', '##########'],
    flyer: ['...............', '.......b.......', '...............', '...............', '...............', '###############', '###############'],
    flyer2: ['.....b.....', '...........', '....ooo....', '...........', '...........', '###....####', '###....####'],
    mover: ['.....ooo.......', '...............', '.......m.......', '...............', '...............', '##..........###', '##..........###'],
    vmover: ['.......ooo.....', '...............', '...............', '.......v.......', '...............', '###.........###', '###.........###'],
    thorn: ['..............', '.....ooo......', '..............', '..............', '.........r....', '##############', '##############'],
    spikePit: ['....oooo....', '............', '............', '............', '####^^^^####', '############'],
    coinsTrail: ['.oooooooooo.', '............', '.BBBBBBBBBB.', '............', '############', '############'],
    goal: ['.....................', '......B..............', '.....BB..............', '....BBB..............', '...BBBB.......F......', '#####################', '#####################'],
    tail: ['................', '################', '################'],
};

const LEVELS = [
    { theme: 'meadow', title: 'First Steps', chunks: ['start', 'flat', 'hill', 'walker', 'gap2', 'blocks', 'flat', 'checkpoint', 'buddyHigh', 'pitPlanks', 'walker', 'coinsTrail', 'goal'] },
    { theme: 'meadow', title: 'Clover Hills', chunks: ['start', 'hill', 'walker2', 'gap2', 'spikes', 'checkpoint', 'buddySpring', 'gap3', 'blocks', 'flyer', 'walker', 'goal'] },
    { theme: 'canyon', title: 'Dusty Trail', chunks: ['start', 'spikes', 'gap3', 'flyer', 'hill', 'walker2', 'checkpoint', 'pitPlanks', 'stairsGap', 'buddyHigh', 'thorn', 'coinsTrail', 'goal'] },
    { theme: 'canyon', title: 'Mesa Hop', chunks: ['start', 'walker2', 'stairsGap', 'flyer2', 'checkpoint', 'spikePit', 'mover', 'buddySpring', 'thorn', 'gap3', 'blocks', 'goal'] },
    { theme: 'frost', title: 'Snowy Steps', chunks: ['start', 'hill', 'mover', 'flyer', 'spikePit', 'checkpoint', 'thorn', 'stairsGap', 'buddyHigh', 'flyer2', 'walker2', 'spikes', 'goal'] },
    { theme: 'frost', title: 'Icicle Pass', chunks: ['start', 'gap3', 'vmover', 'thorn', 'checkpoint', 'mover', 'flyer2', 'spikePit', 'buddySpring', 'stairsGap', 'checkpoint', 'walker2', 'goal'] },
    { theme: 'grove', title: 'Firefly Wood', chunks: ['start', 'thorn', 'flyer2', 'mover', 'checkpoint', 'vmover', 'spikePit', 'stairsGap', 'buddyHigh', 'gap3', 'checkpoint', 'thorn', 'flyer', 'goal'] },
    { theme: 'grove', title: 'Starlit Keep', chunks: ['start', 'stairsGap', 'flyer2', 'vmover', 'thorn', 'checkpoint', 'mover', 'spikePit', 'buddySpring', 'vmover', 'checkpoint', 'walker2', 'thorn', 'flyer2', 'goal'] },
];

// ── endless levels: after the 8 hand-made ones, levels are built from the same
// tested chunks (each chunk is beatable on its own and they all join on flat ground).
// Difficulty stays gentle: mostly easy chunks, at most a few hard ones, checkpoints often.
const EASY_CHUNKS = ['flat', 'hill', 'gap2', 'walker', 'blocks', 'coinsTrail', 'walker2', 'spikes', 'flyer'];
const MID_CHUNKS = ['gap3', 'stairsGap', 'pitPlanks', 'thorn', 'flyer2', 'mover'];
const HARD_CHUNKS = ['spikePit', 'vmover'];
const THEME_ORDER = ['meadow', 'canyon', 'frost', 'grove'];
const TITLE_A = ['Breezy', 'Golden', 'Misty', 'Happy', 'Pebble', 'Lucky', 'Sunny', 'Moonlit', 'Cosy', 'Twinkle', 'Maple', 'Bubble'];
const TITLE_B = ['Meadow', 'Ridge', 'Hollow', 'Trail', 'Hills', 'Path', 'Valley', 'Woods', 'Steps', 'Garden', 'Bridge', 'Glade'];
const genCache = {};
function levelDef(i) {
    if (LEVELS[i]) return LEVELS[i];
    if (genCache[i]) return genCache[i];
    const r = seeded(i * 7919 + 13);
    const pickFrom = (a) => a[Math.floor(r() * a.length)];
    const n = 9 + Math.min(3, Math.floor((i - 8) / 6)); // 9..12 chunks
    const hardMax = Math.min(2, Math.floor((i - 8) / 8)); // 0, then 1, then 2 hard chunks max
    const body = [];
    let hard = 0, last = '';
    for (let k = 0; k < n; k++) {
        let c;
        do {
            const roll = r();
            c = roll < 0.55 ? pickFrom(EASY_CHUNKS) : (roll < 0.9 || hard >= hardMax) ? pickFrom(MID_CHUNKS) : pickFrom(HARD_CHUNKS);
        } while (c === last);
        if (HARD_CHUNKS.includes(c)) hard += 1;
        body.push(c);
        last = c;
    }
    // a caged Bitlet somewhere in the middle, checkpoints every ~4 chunks
    body.splice(Math.floor(n / 2), 0, r() < 0.5 ? 'buddyHigh' : 'buddySpring');
    for (let k = 4; k < body.length; k += 5) body.splice(k, 0, 'checkpoint');
    const def = { theme: THEME_ORDER[Math.floor(i / 2) % THEME_ORDER.length], title: `${pickFrom(TITLE_A)} ${pickFrom(TITLE_B)}`, chunks: ['start', ...body, 'goal'] };
    genCache[i] = def;
    return def;
}

function loadProgress() {
    try {
        const p = JSON.parse(localStorage.getItem(PROG_KEY) || '{}');
        const n = Math.max(LEVELS.length, (p.stars || []).length, (p.best || []).length);
        return { stars: Array.from({ length: n }, (_, i) => (p.stars && p.stars[i]) || 0), best: Array.from({ length: n }, (_, i) => (p.best && p.best[i]) || 0) };
    } catch { return { stars: LEVELS.map(() => 0), best: LEVELS.map(() => 0) }; }
}
function saveProgress(p) { try { localStorage.setItem(PROG_KEY, JSON.stringify(p)); } catch { /* storage blocked */ } }
const isUnlocked = (prog, i) => i === 0 || (prog.stars[i - 1] || 0) > 0;

// tile codes
const EMPTY = 0, GROUND = 1, BRICK = 2, PLANK = 3, SPIKE = 4;

function parseLevel(idx) {
    const L = levelDef(idx);
    const names = [...L.chunks, 'tail'];
    let cols = 0;
    for (const n of names) cols += Math.max(...CHUNKS[n].map((r) => r.length));
    const grid = Array.from({ length: ROWS }, () => new Uint8Array(cols));
    const ents = { coins: [], enemies: [], springs: [], checkpoints: [], cages: [], platforms: [], flag: null, start: { x: 40, y: 200 } };
    let ox = 0;
    for (const n of names) {
        const rows = CHUNKS[n];
        const w = Math.max(...rows.map((r) => r.length));
        const top = ROWS - rows.length;
        rows.forEach((row, ri) => {
            const ty = top + ri;
            for (let cx = 0; cx < w; cx++) {
                const ch = row[cx] || '.';
                const tx = ox + cx;
                const wx = tx * T, wy = ty * T;
                switch (ch) {
                    case '#': grid[ty][tx] = GROUND; break;
                    case 'B': grid[ty][tx] = BRICK; break;
                    case '=': grid[ty][tx] = PLANK; break;
                    case '^': grid[ty][tx] = SPIKE; break;
                    case 'o': ents.coins.push({ x: wx + 8, y: wy + 8, taken: false, ph: tx * 0.7 }); break;
                    case 'g': case 'r': ents.enemies.push({ type: ch, x: wx + 8, y: wy + T, vx: -1, alive: true, squash: 0, t: 0, active: false }); break;
                    case 'b': ents.enemies.push({ type: 'b', x: wx + 8, y: wy + 13, bx: wx + 8, by: wy + 13, vx: -1, alive: true, squash: 0, t: Math.random() * 6, active: false }); break;
                    case 'S': ents.springs.push({ x: wx, y: wy, t: 0 }); break;
                    case 'C': ents.checkpoints.push({ x: wx, y: wy + T, on: false }); break;
                    case 'K': ents.cages.push({ x: wx, y: wy, open: false }); break;
                    case 'F': ents.flag = { x: wx + 7, y: wy + T }; break;
                    case 'P': ents.start = { x: wx + 3, y: wy + T - HH }; break;
                    case 'm': case 'v': ents.platforms.push({ type: ch, cx: wx - T, cy: wy, x: wx - T, y: wy, w: T * 3, h: 6, dx: 0, dy: 0, t: 0 }); break;
                    default: break;
                }
            }
        });
        ox += w;
    }
    return { grid, cols, ents, theme: THEMES[L.theme], idx };
}

// ── pixel sprites ─────────────────────────────────────────────────
function canvas(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, w); c.height = Math.max(1, h);
    return c;
}
function pixSprite(rows, pal, flip = false) {
    const h = rows.length, w = Math.max(...rows.map((r) => r.length));
    const c = canvas(w, h);
    const x = c.getContext('2d');
    rows.forEach((r, y) => {
        for (let i = 0; i < r.length; i++) {
            const col = pal[r[i]];
            if (!col) continue;
            x.fillStyle = col;
            x.fillRect(flip ? w - 1 - i : i, y, 1, 1);
        }
    });
    return c;
}

const HERO_PAL = { k: '#2a1838', o: '#ff8a3d', d: '#cf5520', h: '#ffc27a', c: '#ffe9cf', e: '#2a1838', p: '#ff86a8', t: '#2ad4c4', T: '#138f8c', f: '#4a2b3a' };
const HEAD = [
    '..kk......kk..',
    '.kohk....khok.',
    '.kookkkkkkook.',
    'kohhoooooooodk',
    'kohcccccccccdk',
    'koccccceccecdk',
    'koccccceccecdk',
    'koccccpccccpdk',
    '.kdccccckccdk.',
    '..kttttttttk..',
];
const HEAD_HURT = [...HEAD.slice(0, 5), 'kocccckckkckdk', 'koccccckcckcdk', 'kocccckckkckdk', '.kdcccckkccdk.', HEAD[9]];
const BODY_A = ['tTkdoooooook..', '.Tkdocccoook..', '..kdoccccook..', '..kddooooddk..'];
const BODY_B = ['.tkdoooooook..', 'tTkdocccoook..', '..kdoccccook..', '..kddooooddk..'];
const LEGS = {
    idle: ['...kffk.kffk..', '...kfffkkfffk.'],
    a: ['..kffk...kffk.', '.kfffk....kffk'],
    b: ['....kfffk.....', '....kffffk....'],
    c: ['...kffk.kffk..', '..kffk...kfffk'],
    jump: ['..kffk..kffk..', '...kk....kk...'],
};
const HERO_FRAMES = {
    idle: [...HEAD, ...BODY_A, ...LEGS.idle],
    runA: [...HEAD, ...BODY_A, ...LEGS.a],
    runB: [...HEAD, ...BODY_B, ...LEGS.b],
    runC: [...HEAD, ...BODY_A, ...LEGS.c],
    jump: [...HEAD, ...BODY_B, ...LEGS.jump],
    hurt: [...HEAD_HURT, ...BODY_A, ...LEGS.jump],
};

const MOSS_PAL = { k: '#1d2b24', g: '#5ccf6a', G: '#2f8f45', l: '#c4f7a8', w: '#ffffff', f: '#3a6b3a' };
const MOSS_TOP = [
    '......Gl......',
    '.....kGkk.....',
    '...kkggggkk...',
    '..kglggggggk..',
    '.kglgggggggGk.',
    '.kggwwggwwgGk.',
    'kgggwkggwkgGGk',
    'kgggggggggGGGk',
    'kGggggggggGGGk',
    '.kGGGGGGGGGGk.',
];
const MOSS = [[...MOSS_TOP, '..kffk..kffk..', '...kk....kk...'], [...MOSS_TOP, '...kffkkffk...', '....kk..kk....']];
const BUZZ_PAL = { k: '#2a1650', v: '#b07cff', V: '#6c3fc9', L: '#e3ccff', W: 'rgba(235,248,255,0.9)', w: '#ffffff' };
const BUZZ_BODY = [
    '....kkkkkk....',
    '..kvvvvvvvvk..',
    '.kvLvvvvvwkwk.',
    '.kvvvvvvvvvvk.',
    '.kVvvvvvvvvVk.',
    '..kVVVVVVVVk..',
    '...kkkkkkkk...',
];
const BUZZ = [
    ['...WW...WW....', '..WWWW.WWWW...', '...WWW.WWW....', ...BUZZ_BODY, '..............', '..............'],
    ['..............', '..............', '.WWW....WWW...', ...BUZZ_BODY.map((r, i) => (i === 0 ? 'WWW.kkkkkkWWW.' : r)), '..............', '..............'],
];
const THORN_PAL = { k: '#2a1a14', S: '#b0673a', s: '#7a3f20', w: '#fff4e0', h: '#ffd29a', f: '#5a3020' };
const THORN_TOP = [
    '....w.w.w.....',
    '...wSwSwSw....',
    '..kSSSSSSSk...',
    '.kSSsSSsSSSk..',
    'kSSSSSSSSShhk.',
    'kSSsSSSShhhhk.',
    'kSSSSSSShkhhk.',
    'kSSSSSSShhhhkk',
    '.kSSSSSSShhk..',
    '..kkkkkkkkk...',
];
const THORN = [[...THORN_TOP, '..kfk..kfk....', '..............'], [...THORN_TOP, '...kfk.kfk....', '..............']];
const BIT_PAL = { k: '#5a3a10', Y: '#fffbd0', y: '#ffd84a', O: '#e0a020', p: '#ff8aa8', o: '#ff9a3d', W: '#ffffff' };
const BIT = [
    ['...kkkk...', '..kYYyyk..', 'WkYykykykW', 'WkyyyyyOkW', '.kyypyyOk.', '..kyyyOk..', '...kkkk...', '...o..o...'],
    ['...kkkk...', '..kYYyyk..', '.kYykykyk.', '.kyyyyyOk.', 'WkyypyyOkW', 'W.kyyyOk.W', '...kkkk...', '...o..o...'],
];

function coinFrames() {
    return [1, 0.62, 0.22, 0.62].map((f) => {
        const c = canvas(8, 8);
        const x = c.getContext('2d');
        for (let y = 0; y < 8; y++) {
            const hw = Math.max(0.5, 4 * f * Math.sqrt(Math.max(0, 1 - ((y - 3.5) / 4.1) ** 2)));
            const x0 = Math.round(4 - hw), x1 = Math.round(4 + hw);
            x.fillStyle = '#8a5200'; x.fillRect(x0, y, Math.max(1, x1 - x0), 1);
            if (x1 - x0 > 2) {
                x.fillStyle = '#ffd23d'; x.fillRect(x0 + 1, y, x1 - x0 - 2, 1);
                x.fillStyle = '#fff3a0'; x.fillRect(x0 + 1, y, 1, 1);
                if (f > 0.9 && y >= 2 && y <= 5) { x.fillStyle = '#e09a10'; x.fillRect(4, y, 1, 1); }
            }
        }
        x.fillStyle = '#8a5200'; x.fillRect(Math.round(4 - 2.6 * f), 0, Math.max(1, Math.round(5.2 * f)), 1); x.fillRect(Math.round(4 - 2.6 * f), 7, Math.max(1, Math.round(5.2 * f)), 1);
        return c;
    });
}

function buildSprites(theme) {
    const S = {};
    S.hero = {};
    for (const [k, rows] of Object.entries(HERO_FRAMES)) S.hero[k] = [pixSprite(rows, HERO_PAL), pixSprite(rows, HERO_PAL, true)];
    S.moss = MOSS.map((r) => [pixSprite(r, MOSS_PAL), pixSprite(r, MOSS_PAL, true)]);
    S.buzz = BUZZ.map((r) => [pixSprite(r, BUZZ_PAL), pixSprite(r, BUZZ_PAL, true)]);
    S.thorn = THORN.map((r) => [pixSprite(r, THORN_PAL), pixSprite(r, THORN_PAL, true)]);
    S.bit = BIT.map((r) => pixSprite(r, BIT_PAL));
    S.coin = coinFrames();
    // moving platform
    S.plat = canvas(48, 8);
    {
        const x = S.plat.getContext('2d');
        x.fillStyle = '#3a2a3a'; x.fillRect(0, 0, 48, 7);
        x.fillStyle = theme.brick; x.fillRect(1, 1, 46, 4);
        x.fillStyle = theme.brickHi; x.fillRect(1, 1, 46, 1);
        x.fillStyle = theme.brickDk; x.fillRect(1, 4, 46, 1);
        x.fillStyle = '#fff4d0'; for (let i = 4; i < 48; i += 10) x.fillRect(i, 2, 1, 1);
        x.fillStyle = 'rgba(0,0,0,0.25)'; x.fillRect(2, 7, 44, 1);
    }
    // spring frames (0 = rest, 1 = squashed)
    S.spring = [0, 1].map((sq) => {
        const c = canvas(16, 16);
        const x = c.getContext('2d');
        const top = sq ? 10 : 6;
        x.fillStyle = '#2a2a3a'; x.fillRect(2, 13, 12, 3);
        x.fillStyle = '#8a8fa8'; x.fillRect(3, 14, 10, 1);
        for (let y = top + 2; y < 13; y += 2) { x.fillStyle = '#c9ced8'; x.fillRect(4, y, 8, 1); x.fillStyle = '#6a6f80'; x.fillRect(4, y + 1, 8, 1); }
        x.fillStyle = '#2a1838'; x.fillRect(1, top - 1, 14, 3);
        x.fillStyle = '#ff4f6a'; x.fillRect(2, top - 1, 12, 2);
        x.fillStyle = '#ffb0c0'; x.fillRect(2, top - 1, 12, 1);
        return c;
    });
    // checkpoint flags (off / on two frames)
    S.cp = ['off', 'on0', 'on1'].map((m) => {
        const c = canvas(14, 24);
        const x = c.getContext('2d');
        x.fillStyle = '#2a1838'; x.fillRect(2, 2, 2, 22);
        x.fillStyle = '#d8dce8'; x.fillRect(2, 2, 1, 22);
        x.fillStyle = m === 'off' ? '#8a8fa8' : '#ffd23d';
        x.fillRect(1, 0, 4, 3);
        const col = m === 'off' ? '#6a6f80' : theme.flag;
        const hi = m === 'off' ? '#9aa0b0' : '#ffffff';
        for (let i = 0; i < 9; i++) {
            const wv = m === 'on1' ? (i % 4 < 2 ? 1 : 0) : m === 'on0' ? (i % 4 < 2 ? 0 : 1) : 0;
            const hgt = 7 - Math.floor(i / 3);
            x.fillStyle = col; x.fillRect(4 + i, 3 + wv + (m === 'off' ? 8 : 0), 1, hgt);
            x.fillStyle = hi; x.fillRect(4 + i, 3 + wv + (m === 'off' ? 8 : 0), 1, 1);
        }
        x.fillStyle = '#3a2a3a'; x.fillRect(0, 22, 6, 2);
        return c;
    });
    // cage
    S.cage = canvas(16, 16);
    {
        const x = S.cage.getContext('2d');
        x.fillStyle = '#3a2a3a'; x.fillRect(1, 14, 14, 2); x.fillRect(3, 1, 10, 2); x.fillRect(7, 0, 2, 1);
        x.fillStyle = '#c9ced8';
        for (let i = 2; i <= 13; i += 3) x.fillRect(i, 3, 1, 11);
        x.fillStyle = '#8a8fa8'; x.fillRect(2, 3, 12, 1);
        x.fillStyle = '#ffd23d'; x.fillRect(7, 8, 2, 3);
    }
    // pixel cloud
    S.cloud = canvas(40, 16);
    {
        const x = S.cloud.getContext('2d');
        const blobs = [[4, 8, 10, 8], [10, 4, 14, 12], [20, 2, 12, 14], [28, 6, 10, 10], [2, 10, 36, 6]];
        x.fillStyle = theme.stars ? 'rgba(160,150,230,0.35)' : 'rgba(255,255,255,0.92)';
        for (const [a, b, w, h] of blobs) x.fillRect(a, b, w, h);
        x.fillStyle = theme.stars ? 'rgba(90,80,170,0.35)' : 'rgba(180,210,240,0.8)';
        x.fillRect(2, 14, 36, 2);
    }
    // sky (banded for a pixel look)
    S.sky = canvas(1, 128);
    {
        const x = S.sky.getContext('2d');
        const lerp = (a, b, t) => { const p = parseInt(a.slice(1), 16), q = parseInt(b.slice(1), 16); const r = (s) => (p >> s) & 255, u = (s) => (q >> s) & 255; return `rgb(${Math.round(r(16) + (u(16) - r(16)) * t)},${Math.round(r(8) + (u(8) - r(8)) * t)},${Math.round(r(0) + (u(0) - r(0)) * t)})`; };
        for (let b = 0; b < 16; b++) {
            const t = b / 15;
            const col = t < 0.5 ? lerp(theme.sky[0], theme.sky[1], t * 2) : lerp(theme.sky[1], theme.sky[2], (t - 0.5) * 2);
            x.fillStyle = col; x.fillRect(0, b * 8, 1, 8);
        }
    }
    if (theme.stars) {
        S.stars = canvas(256, 160);
        const x = S.stars.getContext('2d');
        const r = seeded(21);
        for (let i = 0; i < 60; i++) { x.fillStyle = r() < 0.3 ? '#fff6c0' : '#ffffff'; x.globalAlpha = 0.4 + r() * 0.6; x.fillRect(Math.floor(r() * 256), Math.floor(r() * 160), 1, 1); }
        x.globalAlpha = 1;
    }
    // far mountains (256 wide tile)
    const ridge = (h, col, colDk, seed, peaky) => {
        const c = canvas(256, h);
        const x = c.getContext('2d');
        const r = seeded(seed);
        const pts = Array.from({ length: 8 }, () => 6 + r() * (h - 26));
        for (let i = 0; i < 256; i += 2) {
            const tt = (i / 256) * 8;
            const a = pts[Math.floor(tt) % 8], b = pts[(Math.floor(tt) + 1) % 8];
            const f = tt - Math.floor(tt);
            const e = peaky ? (f < 0.5 ? f * 2 : 2 - f * 2) : (1 - Math.cos(f * Math.PI)) / 2;
            const top = Math.round(peaky ? Math.min(a, b) + (1 - e) * Math.abs(a - b) * 0.2 + (1 - e) * 12 : a + (b - a) * e);
            x.fillStyle = col; x.fillRect(i, top, 2, h - top);
            x.fillStyle = colDk; x.fillRect(i, top + 4 + ((i >> 1) % 3), 2, h - top);
            if (peaky && theme === THEMES.frost) { x.fillStyle = '#ffffff'; x.fillRect(i, top, 2, 2); }
        }
        return c;
    };
    S.far = ridge(110, theme.far, theme.farDk, 3, true);
    S.near = ridge(70, theme.near, theme.nearDk, 7, false);
    return S;
}

// prerender the whole static level (tiles + decor) at 1 px per world px
function renderLevel(lv) {
    const { grid, cols, theme } = lv;
    const c = canvas(cols * T, LH);
    const x = c.getContext('2d');
    const r = seeded(lv.idx * 97 + 5);
    const solid = (tx, ty) => tx >= 0 && tx < cols && ty >= 0 && ty < ROWS && (grid[ty][tx] === GROUND || grid[ty][tx] === BRICK);
    for (let ty = 0; ty < ROWS; ty++) {
        for (let tx = 0; tx < cols; tx++) {
            const t = grid[ty][tx];
            const px = tx * T, py = ty * T;
            if (t === GROUND) {
                x.fillStyle = theme.dirt; x.fillRect(px, py, T, T);
                for (let i = 0; i < 6; i++) { x.fillStyle = r() < 0.5 ? theme.dirtDk : theme.dirtHi; x.fillRect(px + Math.floor(r() * 15), py + Math.floor(r() * 15), r() < 0.5 ? 2 : 1, 1); }
                if (!solid(tx - 1, ty)) { x.fillStyle = theme.dirtDk; x.fillRect(px, py, 1, T); }
                if (!solid(tx + 1, ty)) { x.fillStyle = theme.dirtDk; x.fillRect(px + T - 1, py, 1, T); }
                if (!solid(tx, ty - 1)) {
                    x.fillStyle = theme.grassDk; x.fillRect(px, py, T, 6);
                    x.fillStyle = theme.grass; x.fillRect(px, py, T, 4);
                    for (let i = 0; i < T; i += 2) { if ((i + tx) % 4 === 0) { x.fillStyle = theme.grass; x.fillRect(px + i, py + 4, 2, 2); } }
                    x.fillStyle = theme.grassHi; x.fillRect(px, py, T, 1);
                    if (!solid(tx - 1, ty)) { x.fillStyle = theme.grassDk; x.fillRect(px, py, 1, 6); }
                    if (!solid(tx + 1, ty)) { x.fillStyle = theme.grassDk; x.fillRect(px + T - 1, py, 1, 6); }
                    // decor on top
                    if (ty > 0 && grid[ty - 1][tx] === EMPTY) {
                        const d = r();
                        if (d < 0.22) { x.fillStyle = theme.grassDk; x.fillRect(px + 3, py - 2, 1, 2); x.fillRect(px + 5, py - 3, 1, 3); x.fillRect(px + 7, py - 2, 1, 2); }
                        else if (d < 0.34) {
                            const fc = theme.deco[Math.floor(r() * theme.deco.length)];
                            const fx = px + 4 + Math.floor(r() * 8);
                            x.fillStyle = theme.grassDk; x.fillRect(fx, py - 3, 1, 3);
                            x.fillStyle = fc; x.fillRect(fx - 1, py - 5, 3, 1); x.fillRect(fx, py - 6, 1, 3);
                            x.fillStyle = '#ffe680'; x.fillRect(fx, py - 5, 1, 1);
                        } else if (d < 0.4) {
                            x.fillStyle = theme.dirtDk; x.fillRect(px + 6, py - 3, 6, 3);
                            x.fillStyle = theme.dirtHi; x.fillRect(px + 7, py - 3, 3, 1);
                        }
                    }
                }
            } else if (t === BRICK) {
                x.fillStyle = theme.brickDk; x.fillRect(px, py, T, T);
                x.fillStyle = theme.brick;
                x.fillRect(px + 1, py + 1, 14, 6); x.fillRect(px + 1, py + 9, 6, 6); x.fillRect(px + 9, py + 9, 6, 6);
                x.fillStyle = theme.brickHi;
                x.fillRect(px + 1, py + 1, 14, 1); x.fillRect(px + 1, py + 9, 6, 1); x.fillRect(px + 9, py + 9, 6, 1);
                x.fillStyle = 'rgba(0,0,0,0.18)'; x.fillRect(px, py + T - 1, T, 1);
            } else if (t === PLANK) {
                x.fillStyle = '#3a2418'; x.fillRect(px, py, T, 6);
                x.fillStyle = '#c98a52'; x.fillRect(px, py + 1, T, 4);
                x.fillStyle = '#e8b07a'; x.fillRect(px, py + 1, T, 1);
                x.fillStyle = '#8a5a32'; x.fillRect(px + T - 1, py + 1, 1, 4);
                x.fillStyle = '#5a3a20'; x.fillRect(px + 3, py + 3, 1, 1); x.fillRect(px + 12, py + 3, 1, 1);
                x.fillStyle = 'rgba(0,0,0,0.25)'; x.fillRect(px + 2, py + 6, 2, 3); x.fillRect(px + 12, py + 6, 2, 3);
            } else if (t === SPIKE) {
                for (let s = 0; s < 4; s++) {
                    const sx = px + s * 4;
                    for (let k = 0; k < 4; k++) {
                        x.fillStyle = '#4a4f60'; x.fillRect(sx + 2 - Math.ceil(k / 2), py + 8 + k * 2, Math.max(1, Math.ceil(k / 2) * 2), 2);
                        x.fillStyle = '#e8ecf5'; x.fillRect(sx + 2 - Math.ceil(k / 2), py + 8 + k * 2, 1, 2);
                    }
                }
                x.fillStyle = '#ffffff'; for (let s = 0; s < 4; s++) x.fillRect(px + s * 4 + 1, py + 8, 1, 1);
            }
        }
    }
    // pits: banded dark abyss so a gap always reads as "don't fall here"
    for (let tx = 0; tx < cols; tx++) {
        if (grid[ROWS - 1][tx] === GROUND) continue;
        for (let b = 0; b < 6; b++) {
            x.fillStyle = `rgba(12,6,24,${0.12 + b * 0.13})`;
            x.fillRect(tx * T, LH - 36 + b * 6, T, 6);
        }
    }
    return c;
}

// ── game ──────────────────────────────────────────────────────────
class PixelRunGame {
    constructor() {
        this.onUi = null;
        this.prog = loadProgress();
        this.state = 'menu';
        this.t = 0;
        this.input = { left: false, right: false, jump: false };
        this.jumpPressed = false;
        this.viewW = 240; this.viewH = 300; this.scale = 3;
        this.load(0);
    }

    ui(p) { this.onUi?.(p); }

    load(idx) {
        this.idx = idx;
        this.lv = parseLevel(idx);
        this.S = buildSprites(this.lv.theme);
        this.levelCanvas = renderLevel(this.lv);
        this.LW = this.lv.cols * T;
        const e = this.lv.ents;
        this.coins = e.coins; this.enemies = e.enemies; this.springs = e.springs; this.cps = e.checkpoints;
        this.cages = e.cages; this.platforms = e.platforms; this.flag = e.flag;
        this.totalCoins = this.coins.length;
        this.spawn = { ...e.start };
        this.hero = { x: e.start.x, y: e.start.y, vx: 0, vy: 0, ground: false, face: 1, coyote: 0, buffer: 0, inv: 0, anim: 0, squash: 0, ride: null, wasHeld: false };
        this.safe = { x: e.start.x, y: e.start.y };
        this.hearts = MAX_HEARTS; this.coinCount = 0; this.stompPts = 0; this.chain = 0;
        this.buddy = null; this.leaving = []; this.trail = [];
        this.parts = []; this.pops = [];
        this.acc = 0; this.levelT = 0; this.bannerT = 2.2; this.respawnT = 0; this.endT = 0;
        this.camX = 0; this.camY = LH - this.viewH; this.look = 0;
        this.snapCamera();
        this.pushHud();
    }

    setView(w, h, s) { this.viewW = w; this.viewH = h; this.scale = s; this.snapCamera(); }

    pushHud() { this.ui({ hearts: this.hearts, coins: this.coinCount, total: this.totalCoins, buddy: !!this.buddy, level: this.idx }); }

    startLevel(idx) {
        this.load(idx);
        this.state = 'play';
        this.input.left = this.input.right = false;
        this.ui({ phase: 'play', newBest: false });
    }
    pause() { if (this.state === 'play') { this.state = 'paused'; this.ui({ phase: 'paused' }); } }
    resume() { if (this.state === 'paused') { this.state = 'play'; this.ui({ phase: 'play' }); } }
    toMenu() { this.state = 'menu'; this.ui({ phase: 'menu' }); }

    press(name, down) {
        if (name === 'jump') {
            if (down && !this.input.jump) this.jumpPressed = true;
            this.input.jump = down;
        } else this.input[name] = down;
    }
    releaseAll() { this.input.left = this.input.right = this.input.jump = false; }

    solid(tx, ty) {
        if (tx < 0 || tx >= this.lv.cols) return true;
        if (ty < 0 || ty >= ROWS) return false;
        const t = this.lv.grid[ty][tx];
        return t === GROUND || t === BRICK;
    }
    tile(tx, ty) { if (tx < 0 || tx >= this.lv.cols || ty < 0 || ty >= ROWS) return EMPTY; return this.lv.grid[ty][tx]; }

    part(x, y, vx, vy, life, c, size = 1, g = 0) { this.parts.push({ x, y, vx, vy, life, max: life, c, size, g }); }
    pop(x, y, text, c = '#ffe066', big = false) { this.pops.push({ x, y, text, t: big ? 1.2 : 0.8, max: big ? 1.2 : 0.8, c, big }); }
    dust(x, y, n = 5) { for (let i = 0; i < n; i++) this.part(x + rand(-4, 4), y - rand(0, 2), rand(-30, 30), rand(-25, -5), rand(0.25, 0.45), 'rgba(255,255,255,0.8)', Math.random() < 0.5 ? 2 : 1, 40); }
    burst(x, y, cols, n = 10, sp = 70) { for (let i = 0; i < n; i++) { const a = rand(0, 6.28); this.part(x, y, Math.cos(a) * rand(sp * 0.4, sp), Math.sin(a) * rand(sp * 0.4, sp), rand(0.35, 0.7), cols[i % cols.length], Math.random() < 0.4 ? 2 : 1, 120); } }

    snapCamera() {
        if (!this.hero) return;
        const h = this.hero;
        this.camX = clamp(h.x + HW / 2 - this.viewW * 0.4, 0, Math.max(0, this.LW - this.viewW));
        this.camY = this.camTargetY();
    }
    camTargetY() {
        if (this.viewH >= LH) return LH - this.viewH;
        return clamp(this.hero.y - this.viewH * 0.55, 0, LH - this.viewH);
    }

    // ── physics ──
    step(dt) {
        const h = this.hero;
        const inp = this.input;
        const controllable = this.state === 'play' && this.respawnT <= 0;
        // platforms move first and carry their rider
        for (const p of this.platforms) {
            p.t += dt;
            const nx = p.type === 'm' ? p.cx + Math.sin(p.t * 1.3) * 40 : p.cx;
            const ny = p.type === 'v' ? p.cy + Math.sin(p.t * 1.2) * 30 : p.cy;
            p.dx = nx - p.x; p.dy = ny - p.y; p.x = nx; p.y = ny;
        }
        if (h.ride) {
            const p = h.ride;
            if (h.x + HW > p.x && h.x < p.x + p.w && Math.abs(h.y + HH - (p.y - p.dy)) < 1.5) { h.x += p.dx; h.y = p.y - HH; this.moveXCollide(h, 0); }
            else h.ride = null;
        }

        const dir = controllable ? (inp.right ? 1 : 0) - (inp.left ? 1 : 0) : 0;
        if (this.state === 'dying') {
            h.vy = Math.min(MAX_FALL * 1.4, h.vy + G_RISE * dt);
            h.y += h.vy * dt; h.x += h.vx * dt;
            return;
        }
        const acc = h.ground ? ACC_GROUND : ACC_AIR;
        const dec = h.ground ? DEC_GROUND : DEC_AIR;
        if (dir !== 0) {
            if (h.vx !== 0 && Math.sign(h.vx) !== dir) {
                h.vx += dir * (acc + dec) * dt;
                if (h.ground && Math.abs(h.vx) > 50 && Math.random() < 0.3) this.dust(h.x + HW / 2, h.y + HH, 1);
            } else h.vx += dir * acc * dt;
            h.vx = clamp(h.vx, -RUN_MAX, RUN_MAX);
            h.face = dir;
        } else {
            const d = dec * dt;
            h.vx = Math.abs(h.vx) <= d ? 0 : h.vx - Math.sign(h.vx) * d;
        }
        if (this.state === 'goal') h.vx *= Math.pow(0.02, dt);

        // jump: buffer + coyote + variable height
        if (h.ground) h.coyote = COYOTE; else h.coyote -= dt;
        if (this.jumpPressed && controllable) { h.buffer = BUFFER; }
        this.jumpPressed = false;
        h.buffer -= dt;
        if (h.buffer > 0 && h.coyote > 0 && controllable) {
            h.vy = -JUMP_V;
            h.buffer = 0; h.coyote = 0; h.ground = false; h.ride = null; h.cut = true;
            if (!inp.jump) h.vy *= JUMP_CUT;
            h.squash = -1;
            this.dust(h.x + HW / 2, h.y + HH, 4);
            playSound('pop', { haptic: false, shakeScreen: false });
        }
        if (!inp.jump && h.wasHeld && h.vy < 0 && h.cut) { h.vy *= JUMP_CUT; h.cut = false; }
        h.wasHeld = inp.jump;
        let g = h.vy < 0 ? G_RISE : G_FALL;
        if (inp.jump && Math.abs(h.vy) < APEX_V) g *= 0.5;
        h.vy = Math.min(MAX_FALL, h.vy + g * dt);

        this.moveXCollide(h, h.vx * dt);
        const wasGround = h.ground;
        const fallV = h.vy;
        this.moveYCollide(h, h.vy * dt);
        if (h.ground && !wasGround) {
            this.chain = 0;
            if (fallV > 160) { h.squash = 1; this.dust(h.x + HW / 2, h.y + HH, fallV > 280 ? 6 : 3); playSound('step', { haptic: false, shakeScreen: false }); }
        }
        if (h.ground && !h.ride) {
            const l = Math.floor((h.x + 1) / T), r = Math.floor((h.x + HW - 1) / T), b = Math.floor((h.y + HH + 1) / T);
            if (this.solid(l, b) && this.solid(r, b)) { this.safe.x = h.x; this.safe.y = h.y; }
        }
        if (Math.abs(h.vx) > 5 && h.ground) h.anim += Math.abs(h.vx) * dt;
        if (h.y < -40) { h.y = -40; h.vy = Math.max(0, h.vy); }
    }

    moveXCollide(h, dx) {
        h.x += dx;
        const top = Math.floor(h.y / T), bot = Math.floor((h.y + HH - 0.01) / T);
        if (dx > 0 || dx === 0) {
            const c = Math.floor((h.x + HW - 0.01) / T);
            for (let ty = top; ty <= bot; ty++) if (this.solid(c, ty)) { h.x = c * T - HW; if (h.vx > 0) h.vx = 0; break; }
        }
        if (dx < 0 || dx === 0) {
            const c = Math.floor(h.x / T);
            for (let ty = top; ty <= bot; ty++) if (this.solid(c, ty)) { h.x = (c + 1) * T; if (h.vx < 0) h.vx = 0; break; }
        }
    }

    moveYCollide(h, dy) {
        const prevBottom = h.y + HH;
        h.y += dy;
        h.ground = false;
        if (dy >= 0) {
            const row = Math.floor((h.y + HH) / T);
            const l = Math.floor(h.x / T), r = Math.floor((h.x + HW - 0.01) / T);
            for (let tx = l; tx <= r; tx++) {
                const t = this.tile(tx, row);
                if (t === GROUND || t === BRICK || (t === PLANK && prevBottom <= row * T + 0.5)) {
                    h.y = row * T - HH; h.vy = 0; h.ground = true; h.ride = null; break;
                }
            }
            if (!h.ground) {
                for (const p of this.platforms) {
                    if (h.x + HW > p.x + 1 && h.x < p.x + p.w - 1 && prevBottom <= p.y - p.dy + 1 && h.y + HH >= p.y) {
                        h.y = p.y - HH; h.vy = 0; h.ground = true; h.ride = p; break;
                    }
                }
            }
        } else {
            const row = Math.floor(h.y / T);
            const l = Math.floor(h.x / T), r = Math.floor((h.x + HW - 0.01) / T);
            const hitL = this.solid(l, row), hitR = this.solid(r, row);
            if (hitL || hitR) {
                // corner correction: nudge around a ledge corner up to 5px
                if (hitL && !hitR && (l + 1) * T - h.x <= 5 && !this.solid(l + 1, row)) h.x = (l + 1) * T;
                else if (hitR && !hitL && h.x + HW - r * T <= 5 && !this.solid(r - 1, row)) h.x = r * T - HW;
                else { h.y = (row + 1) * T; h.vy = 0; h.cut = false; }
            }
        }
    }

    hurt(fromX) {
        const h = this.hero;
        if (h.inv > 0 || this.state !== 'play') return;
        if (this.buddy) { this.loseBuddy(); h.inv = 1.0; h.vy = -200; h.vx = (h.x + HW / 2 < fromX ? -1 : 1) * 90; return; }
        this.hearts -= 1;
        this.pushHud();
        playSound('hit', { shakeScreen: false });
        shake('soft');
        this.burst(h.x + HW / 2, h.y + HH / 2, ['#ffffff', '#ff8a8a'], 8, 60);
        if (this.hearts <= 0) { this.die(); return; }
        h.inv = 1.3; h.vy = -220; h.vx = (h.x + HW / 2 < fromX ? -1 : 1) * 130; h.ground = false; h.ride = null;
    }

    die() {
        const h = this.hero;
        this.state = 'dying';
        this.endT = 1.3;
        h.vy = -300; h.vx = 0; h.ride = null;
        playSound('lose', { haptic: false, shakeScreen: false });
        shake('medium');
    }

    loseBuddy() {
        const b = this.buddy;
        this.buddy = null;
        this.leaving.push({ x: b.x, y: b.y, t: 1 });
        this.pop(b.x, b.y - 6, 'Bitlet saved you!', '#ffe680', true);
        this.burst(b.x, b.y, ['#fff6a0', '#ffffff', '#ffd84a'], 14, 60);
        playSound('pop', { shakeScreen: false });
        this.pushHud();
    }

    fellInPit() {
        const h = this.hero;
        if (this.buddy) {
            this.loseBuddy();
            h.x = this.safe.x; h.y = this.safe.y - 2; h.vx = 0; h.vy = -260; h.inv = 1.0; h.ride = null;
            this.burst(h.x + HW / 2, h.y + HH, ['#fff6a0', '#ffffff'], 12, 50);
            return;
        }
        this.hearts -= 1;
        this.pushHud();
        playSound('hit', { shakeScreen: false });
        if (this.hearts <= 0) { this.state = 'dying'; this.endT = 0.6; h.vy = 0; return; }
        this.respawnT = 0.55;
    }

    respawn() {
        const h = this.hero;
        h.x = this.spawn.x; h.y = this.spawn.y; h.vx = 0; h.vy = 0; h.inv = 1.2; h.ride = null; h.ground = false;
        this.snapCamera();
        this.burst(h.x + HW / 2, h.y + HH / 2, ['#ffffff', '#7ff7d8'], 12, 50);
    }

    reachGoal() {
        this.state = 'goal';
        this.endT = 1.7;
        const h = this.hero;
        if (h.ground) { h.vy = -260; h.ground = false; }
        playSound('clear', { shakeScreen: false });
        const th = this.lv.theme;
        for (let i = 0; i < 40; i++) this.part(this.flag.x + rand(-30, 30), this.flag.y - 100 + rand(-10, 10), rand(-60, 60), rand(-80, 10), rand(0.8, 1.6), [th.flag, '#ffd23d', '#ffffff', '#7ff7d8', '#ff8ab0'][i % 5], 2, 90);
    }

    finish(win) {
        this.state = 'over';
        const coinsOk = this.coinCount >= Math.ceil(this.totalCoins * 0.75);
        const buddyOk = !!this.buddy;
        const stars = win ? 1 + (coinsOk ? 1 : 0) + (buddyOk ? 1 : 0) : 0;
        const score = this.coinCount * 10 + this.stompPts + (win ? this.hearts * 100 + (buddyOk ? 250 : 0) + Math.max(0, 300 - Math.floor(this.levelT) * 2) : 0);
        const prevBest = this.prog.best[this.idx] || 0;
        const newBest = win && score > prevBest;
        if (win) {
            this.prog.stars[this.idx] = Math.max(this.prog.stars[this.idx] || 0, stars);
            this.prog.best[this.idx] = Math.max(prevBest, score);
            saveProgress(this.prog);
            if (score > loadNum(BEST_KEY)) saveNum(BEST_KEY, score);
            reportGame(newBest ? 'best' : 'win', { bonus: Math.min(60, stars * 10 + Math.floor(score / 60)) });
            playSound('win', { shakeScreen: false });
        } else {
            reportGame('lose', { bonus: Math.min(20, this.coinCount) });
            playSound('lose', { shakeScreen: false });
        }
        this.ui({
            phase: 'over', win, score, stars, newBest, best: Math.max(prevBest, win ? score : 0), coins: this.coinCount, total: this.totalCoins,
            buddyOk, coinsOk, hasNext: true, prog: { stars: [...this.prog.stars], best: [...this.prog.best] },
        });
    }

    update(rawDt) {
        this.t += rawDt;
        const dt = rawDt;
        // particles / pops always animate
        for (const p of this.parts) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += p.g * dt; p.vx *= Math.pow(0.3, dt); p.life -= dt; }
        compact(this.parts, (p) => p.life > 0);
        for (const p of this.pops) { p.y -= 16 * dt; p.t -= dt; }
        compact(this.pops, (p) => p.t > 0);
        for (const b of this.leaving) { b.t -= dt * 0.8; b.y -= 50 * dt; b.x += Math.sin(b.t * 12) * 30 * dt; }
        compact(this.leaving, (b) => b.t > 0);

        if (this.state === 'menu' || this.state === 'paused' || this.state === 'over') { this.updateCamera(dt); return; }
        this.levelT += this.state === 'play' ? dt : 0;
        this.bannerT = Math.max(0, this.bannerT - dt);

        if (this.respawnT > 0) {
            this.respawnT -= dt;
            if (this.respawnT <= 0) this.respawn();
            return;
        }

        this.acc += dt;
        let n = 0;
        while (this.acc >= STEP && n < 8) { this.step(STEP); this.acc -= STEP; n++; }
        if (n >= 8) this.acc = 0;

        const h = this.hero;
        h.inv = Math.max(0, h.inv - dt);
        h.squash += (0 - h.squash) * Math.min(1, dt * 12);
        if (this.state === 'dying' || this.state === 'goal') {
            this.endT -= dt;
            if (this.state === 'goal') {
                if (Math.random() < 0.4 * dt * 60) this.part(this.flag.x + rand(-40, 40), this.flag.y - 120, rand(-10, 10), rand(20, 50), 1.2, ['#ffd23d', '#ffffff', this.lv.theme.flag][Math.floor(Math.random() * 3)], 2, 20);
            }
            if (this.endT <= 0) this.finish(this.state === 'goal');
            this.updateCamera(dt);
            this.updateBuddy(dt);
            return;
        }

        // fell into a pit
        if (h.y > LH + 24) { this.fellInPit(); return; }

        const hx0 = h.x, hy0 = h.y, hx1 = h.x + HW, hy1 = h.y + HH;
        // spikes
        {
            const l = Math.floor(hx0 / T), r = Math.floor((hx1 - 0.01) / T), t0 = Math.floor(hy0 / T), b0 = Math.floor((hy1 - 0.01) / T);
            for (let ty = t0; ty <= b0; ty++) for (let tx = l; tx <= r; tx++) {
                if (this.tile(tx, ty) === SPIKE && hx1 > tx * T + 2 && hx0 < tx * T + 14 && hy1 > ty * T + 9) { this.hurt(tx * T + 8); }
            }
        }
        // coins
        for (const c of this.coins) {
            if (c.taken) continue;
            if (hx1 > c.x - 5 && hx0 < c.x + 5 && hy1 > c.y - 5 && hy0 < c.y + 5) {
                c.taken = true; this.coinCount += 1;
                playSound('coin', { haptic: false, shakeScreen: false });
                this.burst(c.x, c.y, ['#ffd23d', '#fff3a0', '#ffffff'], 6, 40);
                this.pop(c.x, c.y - 6, '+10');
                this.pushHud();
            }
        }
        // springs
        for (const s of this.springs) {
            s.t = Math.max(0, s.t - dt);
            if (h.vy >= 0 && hx1 > s.x + 2 && hx0 < s.x + 14 && hy1 >= s.y + 6 && hy1 <= s.y + 16) {
                h.vy = -SPRING_V; h.ground = false; h.ride = null; h.cut = false; h.squash = -1; s.t = 0.25;
                playSound('boost', { shakeScreen: false });
                this.burst(s.x + 8, s.y + 6, ['#ff4f6a', '#ffffff'], 8, 50);
            }
        }
        // checkpoints
        for (const cp of this.cps) {
            if (!cp.on && hx1 > cp.x && hx0 < cp.x + 12 && hy1 > cp.y - 24) {
                cp.on = true;
                this.spawn = { x: cp.x + 2, y: cp.y - HH };
                if (this.hearts < MAX_HEARTS) { this.hearts += 1; this.pushHud(); this.pop(cp.x + 6, cp.y - 30, 'Checkpoint +♥', '#ff9ab8', true); }
                else this.pop(cp.x + 6, cp.y - 30, 'Checkpoint!', '#7ff7d8', true);
                playSound('turn', { shakeScreen: false });
                this.burst(cp.x + 8, cp.y - 20, [this.lv.theme.flag, '#ffffff', '#ffd23d'], 14, 60);
            }
        }
        // caged Bitlet
        for (const cg of this.cages) {
            if (!cg.open && hx1 > cg.x + 1 && hx0 < cg.x + 15 && hy1 > cg.y && hy0 < cg.y + 16) {
                cg.open = true;
                this.buddy = { x: cg.x + 8, y: cg.y + 8, t: 0 };
                this.pop(cg.x + 8, cg.y - 6, 'Bitlet freed!', '#ffe680', true);
                playSound('combo', { shakeScreen: false });
                this.burst(cg.x + 8, cg.y + 8, ['#fff6a0', '#ffffff', '#ffd84a', '#c9ced8'], 18, 70);
                this.pushHud();
            }
        }
        // enemies
        const spdMul = 1 + Math.min(7, this.idx) * 0.05; // gentle cap: endless levels never get faster than level 8
        for (const e of this.enemies) {
            if (!e.alive) { e.squash -= dt; continue; }
            if (!e.active) { if (Math.abs(e.x - (this.camX + this.viewW / 2)) < this.viewW * 0.5 + 40) e.active = true; else continue; }
            e.t += dt;
            if (e.type === 'b') {
                const ox = e.x;
                e.x = e.bx + Math.sin(e.t * 0.9) * 30;
                e.y = e.by + Math.sin(e.t * 3.2) * 4;
                e.vx = e.x >= ox ? 1 : -1;
            } else {
                const sp = (e.type === 'r' ? 18 : 24) * spdMul;
                const nx = e.x + e.vx * sp * dt;
                const front = nx + e.vx * 6;
                const ftx = Math.floor(front / T), fty = Math.floor((e.y - 4) / T), below = Math.floor((e.y + 2) / T);
                const groundAhead = this.solid(ftx, below) || this.tile(ftx, below) === PLANK;
                if (this.solid(ftx, fty) || !groundAhead || this.tile(ftx, fty) === SPIKE) e.vx = -e.vx; else e.x = nx;
            }
            // vs hero
            const ex0 = e.x - 6, ex1 = e.x + 6, ey0 = e.y - 10, ey1 = e.y;
            if (hx1 > ex0 && hx0 < ex1 && hy1 > ey0 && hy0 < ey1) {
                const prevBottom = hy1 - h.vy * (1 / 60);
                if (e.type !== 'r' && h.vy > 0 && prevBottom <= ey0 + 6) {
                    e.alive = false; e.squash = 0.4;
                    this.chain += 1;
                    const pts = 25 * this.chain;
                    this.stompPts += pts;
                    h.vy = this.input.jump ? -360 : -240; h.cut = true; h.ground = false;
                    this.pop(e.x, ey0 - 4, this.chain > 1 ? `x${this.chain} +${pts}` : `+${pts}`, '#ffffff');
                    this.burst(e.x, ey0 + 4, e.type === 'b' ? ['#b07cff', '#ffffff'] : ['#5ccf6a', '#c4f7a8', '#ffffff'], 10, 60);
                    playSound('place', { shakeScreen: false });
                } else this.hurt(e.x);
            }
        }
        // goal
        if (this.flag && hx1 >= this.flag.x && hy1 > this.flag.y - 96) this.reachGoal();

        this.updateBuddy(dt);
        this.updateCamera(dt);
    }

    updateBuddy(dt) {
        const h = this.hero;
        this.trail.push({ x: h.x + HW / 2 - h.face * 12, y: h.y - 6 });
        if (this.trail.length > 14) this.trail.shift();
        const b = this.buddy;
        if (!b) return;
        b.t += dt;
        const tg = this.trail[0];
        b.x += (tg.x - b.x) * Math.min(1, dt * 7);
        b.y += (tg.y + Math.sin(b.t * 5) * 2 - b.y) * Math.min(1, dt * 7);
        if (Math.random() < dt * 6) this.part(b.x + rand(-3, 3), b.y + 3, rand(-6, 6), rand(4, 14), 0.5, '#fff6a0', 1, 0);
    }

    updateCamera(dt) {
        const h = this.hero;
        this.look += (h.face * 22 - this.look) * Math.min(1, dt * 2.5);
        const tx = clamp(h.x + HW / 2 - this.viewW * 0.42 + this.look, 0, Math.max(0, this.LW - this.viewW));
        this.camX += (tx - this.camX) * Math.min(1, dt * 7);
        const ty = this.camTargetY();
        this.camY += (ty - this.camY) * Math.min(1, dt * 4);
    }

    // ── drawing ──
    draw(ctx, devW, devH) {
        const S = this.S, s = this.scale;
        const th = this.lv.theme;
        const vw = this.viewW, vh = this.viewH;
        ctx.imageSmoothingEnabled = false;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(S.sky, 0, 0, 1, 128, 0, 0, devW, devH);
        ctx.setTransform(s, 0, 0, s, 0, 0);
        if (S.stars) { const o = mod(this.camX * 0.05, 256); for (let x = -o; x < vw; x += 256) ctx.drawImage(S.stars, Math.round(x), 0); }
        // sun/moon (screen space)
        const sx = vw * 0.78, sy = 26;
        ctx.fillStyle = th.stars ? '#f4f0ff' : '#fff6c0';
        ctx.fillRect(Math.round(sx) - 6, sy - 4, 12, 8); ctx.fillRect(Math.round(sx) - 4, sy - 6, 8, 12);
        if (th.stars) { ctx.fillStyle = th.sky[0]; ctx.fillRect(Math.round(sx) - 1, sy - 5, 6, 8); }
        const camX = this.camX, camY = this.camY;
        const ry = (y) => Math.round(y * s) / s;
        // clouds
        for (let i = 0; i < 5; i++) {
            const cx = mod(i * 97 - camX * 0.12 - this.t * 3, vw + 60) - 50;
            ctx.drawImage(S.cloud, Math.round(cx), 30 + ((i * 37) % 70) - Math.round(camY * 0.1));
        }
        // parallax ridges anchored to the level ground line
        const groundScreen = LH - 2 * T - camY;
        const farY = Math.round(groundScreen - 100 + (LH - this.viewH - camY) * -0.4);
        for (let x = -mod(camX * 0.18, 256); x < vw; x += 256) ctx.drawImage(S.far, Math.round(x), farY);
        const nearY = Math.round(groundScreen - 52);
        for (let x = -mod(camX * 0.4, 256); x < vw; x += 256) ctx.drawImage(S.near, Math.round(x), nearY);
        ctx.fillStyle = th.nearDk; ctx.fillRect(0, nearY + 69, vw, Math.max(0, vh - nearY - 69));

        // world
        const ox = Math.round(camX * s) / s, oy = Math.round(camY * s) / s;
        ctx.setTransform(s, 0, 0, s, -Math.round(camX * s), -Math.round(camY * s));
        const sx0 = Math.max(0, Math.floor(ox)), sy0 = Math.max(0, Math.floor(oy));
        const sw = Math.min(this.LW - sx0, Math.ceil(vw) + 2), sh = Math.min(LH - sy0, Math.ceil(vh) + 2);
        if (sw > 0 && sh > 0) ctx.drawImage(this.levelCanvas, sx0, sy0, sw, sh, sx0, sy0, sw, sh);
        const vis = (x, w = 16) => x + w > ox - 8 && x < ox + vw + 8;

        // goal flag
        if (this.flag && vis(this.flag.x - 20, 60)) {
            const f = this.flag;
            const top = f.y - 96;
            ctx.fillStyle = '#2a1838'; ctx.fillRect(f.x - 1, top, 3, 96);
            ctx.fillStyle = '#e8ecf5'; ctx.fillRect(f.x, top, 1, 96);
            ctx.fillStyle = '#ffd23d'; ctx.fillRect(f.x - 2, top - 4, 5, 5);
            ctx.fillStyle = '#fff6c0'; ctx.fillRect(f.x - 1, top - 4, 2, 2);
            const raise = this.state === 'goal' || (this.state === 'over') ? 0 : 50;
            for (let i = 0; i < 20; i++) {
                const wv = Math.round(Math.sin(this.t * 6 - i * 0.5) * 1.5);
                const hh = 14 - Math.floor(i / 3);
                ctx.fillStyle = th.flag; ctx.fillRect(f.x + 2 + i, top + 2 + raise + wv, 1, hh);
                ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fillRect(f.x + 2 + i, top + 2 + raise + wv, 1, 1);
            }
            ctx.fillStyle = '#3a2a3a'; ctx.fillRect(f.x - 4, f.y - 3, 9, 3);
        }
        for (const cp of this.cps) {
            if (!vis(cp.x)) continue;
            const spr = cp.on ? S.cp[1 + (Math.floor(this.t * 6) % 2)] : S.cp[0];
            ctx.drawImage(spr, cp.x + 2, cp.y - 24);
        }
        for (const sp of this.springs) if (vis(sp.x)) ctx.drawImage(S.spring[sp.t > 0.12 ? 1 : 0], sp.x, sp.y);
        for (const cg of this.cages) {
            if (cg.open || !vis(cg.x)) continue;
            const bob = Math.round(Math.sin(this.t * 4) * 1);
            ctx.drawImage(S.bit[Math.floor(this.t * 5) % 2], cg.x + 3, cg.y + 5 + bob, 10, 8);
            ctx.drawImage(S.cage, cg.x, cg.y);
            if (Math.floor(this.t * 2) % 2 === 0) { ctx.fillStyle = '#fff6a0'; ctx.fillRect(cg.x + 7, cg.y - 6, 2, 2); }
        }
        for (const p of this.platforms) if (vis(p.x, p.w)) ctx.drawImage(S.plat, ry(p.x), ry(p.y));
        // coins
        const cf = Math.floor(this.t * 8);
        for (const c of this.coins) {
            if (c.taken || !vis(c.x - 4, 8)) continue;
            const fr = S.coin[(cf + Math.floor(c.ph)) % 4];
            ctx.drawImage(fr, Math.round(c.x - 4), Math.round(c.y - 4 + Math.sin(this.t * 3 + c.ph) * 1));
        }
        // enemies
        for (const e of this.enemies) {
            if (!vis(e.x - 8)) continue;
            if (!e.alive) {
                if (e.squash <= 0) continue;
                const spr = (e.type === 'b' ? S.buzz : e.type === 'r' ? S.thorn : S.moss)[0][0];
                ctx.globalAlpha = clamp(e.squash / 0.4, 0, 1);
                ctx.drawImage(spr, Math.round(e.x - 7), Math.round(e.y - 5), 14, 5);
                ctx.globalAlpha = 1;
                continue;
            }
            const fi = Math.floor(e.t * (e.type === 'b' ? 12 : 6)) % 2;
            const set = e.type === 'b' ? S.buzz : e.type === 'r' ? S.thorn : S.moss;
            const spr = set[fi][e.vx > 0 ? 0 : 1];
            ctx.drawImage(spr, ry(e.x - 7), ry(e.y - 12));
        }
        // buddy
        const drawBit = (b, a = 1) => { ctx.globalAlpha = a; ctx.drawImage(S.bit[Math.floor(this.t * 10) % 2], ry(b.x - 5), ry(b.y - 4)); ctx.globalAlpha = 1; };
        if (this.buddy) drawBit(this.buddy);
        for (const b of this.leaving) drawBit(b, clamp(b.t, 0, 1));
        // hero
        const h = this.hero;
        const hidden = this.respawnT > 0 || (h.inv > 0 && this.state === 'play' && Math.floor(this.t * 12) % 2 === 0);
        if (!hidden) {
            let key = 'idle';
            if (this.state === 'dying') key = 'hurt';
            else if (!h.ground) key = 'jump';
            else if (Math.abs(h.vx) > 8) key = ['runA', 'runB', 'runC', 'runB'][Math.floor(h.anim / 9) % 4];
            const spr = S.hero[key][h.face >= 0 ? 0 : 1];
            const sq = h.squash;
            const sxs = 1 + sq * 0.18, sys = 1 - sq * 0.18;
            const bx = h.x + HW / 2, by = h.y + HH;
            const w = 14 * sxs, hh = 16 * sys;
            const bob = key === 'runB' ? -1 : 0;
            ctx.drawImage(spr, ry(bx - w / 2), ry(by - hh + 0.0 + bob), w, hh);
        }
        // particles
        for (const p of this.parts) {
            ctx.globalAlpha = clamp(p.life / p.max * 1.5, 0, 1);
            ctx.fillStyle = p.c;
            ctx.fillRect(ry(p.x), ry(p.y), p.size, p.size);
        }
        ctx.globalAlpha = 1;
        // pops (crisp text)
        ctx.textAlign = 'center';
        ctx.lineJoin = 'round';
        for (const p of this.pops) {
            const sc = easeOutBack(clamp((p.max - p.t) / 0.2, 0, 1));
            ctx.globalAlpha = clamp(p.t * 2.5, 0, 1);
            ctx.save(); ctx.translate(p.x, p.y); ctx.scale(sc, sc);
            ctx.font = p.big ? '900 8px Outfit, system-ui, sans-serif' : '800 6.5px Outfit, system-ui, sans-serif';
            ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(20,10,40,0.85)';
            ctx.strokeText(p.text, 0, 0); ctx.fillStyle = p.c; ctx.fillText(p.text, 0, 0);
            ctx.restore();
        }
        ctx.globalAlpha = 1;

        // screen-space overlays
        ctx.setTransform(s, 0, 0, s, 0, 0);
        if (this.respawnT > 0) { ctx.fillStyle = `rgba(10,5,25,${clamp(1 - this.respawnT / 0.55, 0, 1) * 0.7})`; ctx.fillRect(0, 0, vw, vh); }
        if (this.bannerT > 0 && this.state === 'play') {
            const a = clamp(Math.min(this.bannerT, 2.2 - this.bannerT) * 4, 0, 1);
            const slide = (1 - easeOutBack(clamp((2.2 - this.bannerT) / 0.35, 0, 1))) * 30;
            ctx.globalAlpha = a;
            ctx.fillStyle = 'rgba(15,10,35,0.6)'; ctx.fillRect(0, vh * 0.3 - 18, vw, 32);
            ctx.textAlign = 'center';
            ctx.font = '800 7px Outfit, system-ui, sans-serif'; ctx.fillStyle = '#ffe680';
            ctx.fillText(`LEVEL ${this.idx + 1} · ${th.name.toUpperCase()}`, vw / 2 + slide, vh * 0.3 - 6, vw - 12);
            ctx.font = '900 12px Outfit, system-ui, sans-serif'; ctx.fillStyle = '#ffffff';
            ctx.fillText(levelDef(this.idx).title, vw / 2 - slide, vh * 0.3 + 8, vw - 12);
            ctx.globalAlpha = 1;
        }
    }
}

// ── UI ────────────────────────────────────────────────────────────
const SPRING = { type: 'spring', stiffness: 300, damping: 20 };
const ACCENT = 'linear-gradient(135deg,#fb923c,#ea580c)';

function Card({ children, wide }) {
    return (
        <motion.div initial={{ scale: 0.82, y: 18, opacity: 0 }} animate={{ scale: 1, y: 0, opacity: 1 }} transition={SPRING}
            className={`w-full ${wide ? 'max-w-[330px]' : 'max-w-[296px]'} rounded-[26px] p-[2px] bg-gradient-to-b from-orange-300 via-amber-400/60 to-rose-400/60 shadow-[0_20px_50px_rgba(0,0,0,0.55)]`}>
            <div className="rounded-[24px] bg-gradient-to-b from-[#3a1a12] to-[#190a08] px-4 py-5 text-center">{children}</div>
        </motion.div>
    );
}

function Stars({ n, size = 18, animate }) {
    return (
        <div className="flex items-center justify-center gap-1">
            {[0, 1, 2].map((i) => (
                <motion.span key={i} initial={animate ? { scale: 0, rotate: -40 } : false} animate={{ scale: 1, rotate: 0 }} transition={{ ...SPRING, delay: animate ? 0.25 + i * 0.18 : 0 }}>
                    <Star size={size} className={i < n ? 'fill-amber-300 text-amber-400 drop-shadow-[0_2px_0_rgba(0,0,0,0.3)]' : 'fill-white/10 text-white/20'} />
                </motion.span>
            ))}
        </div>
    );
}

function LevelGrid({ prog, onPick }) {
    return (
        <div className="grid grid-cols-4 gap-2 mt-3 max-h-[46vh] overflow-y-auto no-scrollbar pr-0.5">
            {Array.from({ length: Math.ceil(Math.max(LEVELS.length, prog.stars.filter(x => x > 0).length + 4) / 4) * 4 }, (_, i) => levelDef(i)).map((L, i) => {
                const open = isUnlocked(prog, i);
                const th = THEMES[L.theme];
                return (
                    <button key={i} type="button" disabled={!open} onClick={() => onPick(i)}
                        className="relative min-h-[64px] rounded-2xl border border-white/15 flex flex-col items-center justify-center gap-0.5 active:scale-95 transition-transform disabled:opacity-60"
                        style={{ background: open ? `linear-gradient(180deg, ${th.sky[1]}, ${th.dirt})` : 'rgba(255,255,255,0.06)' }}>
                        {open ? <span className="font-display font-black text-xl text-white drop-shadow-[0_2px_0_rgba(0,0,0,0.45)]">{i + 1}</span> : <Lock size={18} className="text-white/60" />}
                        <Stars n={prog.stars[i] || 0} size={11} />
                    </button>
                );
            })}
        </div>
    );
}

function HowTo({ onGo, label }) {
    const rows = [
        ['◀ ▶', 'Run with the arrows. Tap Jump for a hop, hold it to leap higher.'],
        ['👟', 'Stomp Mossies and Buzzlets. Avoid spikes and spiky Thornles.'],
        ['🐤', 'Free the caged Bitlet: it saves you once and gives the 3rd star.'],
    ];
    return (
        <Card>
            <div className="text-[11px] font-black tracking-[0.3em] text-orange-200/80">HOW TO PLAY</div>
            <div className="font-display font-extrabold text-2xl text-white mt-1">Pixel Run</div>
            <div className="mt-3 space-y-2 text-left">
                {rows.map(([i, t]) => (
                    <div key={t} className="flex gap-2.5 items-start rounded-xl bg-white/[0.07] px-3 py-2">
                        <span className="text-sm leading-5 font-bold min-w-[26px] text-center">{i}</span><span className="text-[13px] leading-5 text-white/85">{t}</span>
                    </div>
                ))}
            </div>
            <div className="mt-3 text-[11px] text-white/55">Stars: finish · 75% coins · Bitlet at the flag</div>
            <button type="button" className="btn-primary w-full mt-4 min-h-[48px]" style={{ background: ACCENT }} onClick={onGo}><Play size={18} /> {label}</button>
        </Card>
    );
}

function Overlay({ ui, help, prog, onPick, onResume, onHome, onHelpDone, onMenu, onRetry, onNext }) {
    const show = help || ui.phase !== 'play';
    const key = help ? 'help' : ui.phase;
    const totalStars = prog.stars.reduce((a, b) => a + (b || 0), 0);
    return (
        <AnimatePresence>
            {show && (
                <motion.div key={key} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }}
                    className="absolute inset-0 z-20 flex items-center justify-center p-3 bg-[#120604]/55">
                    {help && <HowTo onGo={onHelpDone} label="Got it" />}
                    {!help && ui.phase === 'menu' && (
                        <Card wide>
                            <div className="font-display font-extrabold text-3xl text-white">Pixel Run</div>
                            <div className="text-white/70 text-sm mt-1">Run, hop, stomp — and rescue the Bitlets.</div>
                            <div className="mt-3 flex items-center justify-center gap-2 text-xs font-bold">
                                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-amber-200"><Crown size={13} className="fill-amber-300 text-amber-400" /> Best {ui.bestAll}</span>
                                <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-3 py-1 text-amber-200"><Star size={12} className="fill-amber-300 text-amber-400" /> {totalStars}</span>
                            </div>
                            <LevelGrid prog={prog} onPick={onPick} />
                        </Card>
                    )}
                    {!help && ui.phase === 'paused' && (
                        <Card>
                            <div className="font-display font-extrabold text-2xl text-white">Paused</div>
                            <div className="mt-1 text-sm text-white/60">Level {ui.level + 1} · {ui.coins}/{ui.total} coins</div>
                            <button type="button" className="btn-primary w-full mt-4 min-h-[48px]" style={{ background: ACCENT }} onClick={onResume}><Play size={18} /> Resume</button>
                            <div className="mt-2 flex gap-2">
                                <button type="button" className="flex-1 min-h-[46px] rounded-2xl bg-white/10 border border-white/15 font-bold text-white/85 inline-flex items-center justify-center gap-1.5" onClick={onRetry}><RotateCcw size={16} /> Restart</button>
                                <button type="button" className="flex-1 min-h-[46px] rounded-2xl bg-white/10 border border-white/15 font-bold text-white/85 inline-flex items-center justify-center gap-1.5" onClick={onMenu}><LayoutGrid size={16} /> Levels</button>
                            </div>
                            <button type="button" className="w-full mt-2 min-h-[46px] rounded-2xl bg-white/5 border border-white/10 font-bold text-white/70 inline-flex items-center justify-center gap-2" onClick={onHome}><Home size={16} /> Home</button>
                        </Card>
                    )}
                    {!help && ui.phase === 'over' && (
                        <Card>
                            <div className="text-[11px] font-black tracking-[0.35em] text-orange-200/80">{ui.win ? (ui.newBest ? 'NEW BEST' : 'LEVEL CLEAR') : 'OUT OF HEARTS'}</div>
                            {ui.win && <div className="mt-2"><Stars n={ui.stars} size={34} animate /></div>}
                            <motion.div initial={{ scale: 0.4 }} animate={{ scale: 1 }} transition={{ ...SPRING, delay: 0.08 }}
                                className="mt-1 font-display font-black text-6xl text-white drop-shadow-[0_4px_0_rgba(0,0,0,0.25)]">{ui.score}</motion.div>
                            <div className="mt-1 flex items-center justify-center gap-1.5 text-sm font-bold text-amber-200">
                                <Crown size={16} className="fill-amber-300 text-amber-400" /> Best {ui.best}
                            </div>
                            {ui.newBest && <div className="mt-2 inline-flex rounded-full bg-amber-400/20 border border-amber-300/40 px-3 py-0.5 text-[11px] font-extrabold text-amber-200">New personal best!</div>}
                            <div className="mt-3 grid grid-cols-2 gap-2 text-[12px]">
                                <div className={`rounded-xl px-2 py-1.5 ${ui.coinsOk ? 'bg-amber-400/15 text-amber-100' : 'bg-white/5 text-white/60'}`}>🪙 {ui.coins}/{ui.total} coins</div>
                                <div className={`rounded-xl px-2 py-1.5 ${ui.buddyOk ? 'bg-amber-400/15 text-amber-100' : 'bg-white/5 text-white/60'}`}>🐤 {ui.buddyOk ? 'Bitlet home' : 'No Bitlet'}</div>
                            </div>
                            {ui.win && ui.hasNext && (
                                <button type="button" onClick={onNext} className="btn-primary w-full mt-4 min-h-[48px]" style={{ background: ACCENT }}>Next level <ChevronRight size={18} /></button>
                            )}
                            <div className={`${ui.win && ui.hasNext ? 'mt-2' : 'mt-4'} flex gap-2`}>
                                <button type="button" onClick={onHome} className="flex-1 min-h-[48px] rounded-2xl font-bold bg-white/10 border border-white/15 inline-flex items-center justify-center gap-1.5"><Home size={16} /> Home</button>
                                <button type="button" onClick={onRetry} className="flex-[1.5] min-h-[48px] rounded-2xl font-display text-lg font-black text-[#3a1600] bg-gradient-to-b from-yellow-200 to-amber-400 shadow-[0_4px_0_#b45309] inline-flex items-center justify-center gap-1.5"><RotateCcw size={18} /> Play again</button>
                            </div>
                            <button type="button" onClick={onMenu} className="mt-2 min-h-[44px] w-full text-[13px] font-bold text-white/65 inline-flex items-center justify-center gap-1.5"><LayoutGrid size={14} /> All levels</button>
                        </Card>
                    )}
                </motion.div>
            )}
        </AnimatePresence>
    );
}

// slide-able left/right pad: one element, decides by thumb x, supports multitouch
function DPad({ gameRef }) {
    const ptrs = useRef(new Map());
    const [dir, setDir] = useState(0);
    const sync = () => {
        let l = false, r = false;
        for (const d of ptrs.current.values()) { if (d < 0) l = true; else r = true; }
        gameRef.current?.press('left', l);
        gameRef.current?.press('right', r);
        setDir(l && !r ? -1 : r && !l ? 1 : 0);
    };
    const at = (e) => { const rc = e.currentTarget.getBoundingClientRect(); return e.clientX - rc.left < rc.width / 2 ? -1 : 1; };
    const down = (e) => { e.preventDefault(); try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ } ptrs.current.set(e.pointerId, at(e)); sync(); };
    const move = (e) => { if (!ptrs.current.has(e.pointerId)) return; const d = at(e); if (d !== ptrs.current.get(e.pointerId)) { ptrs.current.set(e.pointerId, d); sync(); } };
    const up = (e) => { if (ptrs.current.delete(e.pointerId)) sync(); };
    const half = (active) => `h-full flex-1 grid place-items-center rounded-2xl transition-transform ${active ? 'bg-gradient-to-b from-orange-300/50 to-orange-500/40 translate-y-[2px]' : 'bg-gradient-to-b from-white/20 to-white/5'} border border-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_8px_18px_rgba(0,0,0,0.35)]`;
    return (
        <div data-fx="off" role="group" aria-label="Move left or right" className="h-[76px] w-[176px] flex gap-2 select-none" style={{ touchAction: 'none' }}
            onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up} onContextMenu={(e) => e.preventDefault()}>
            <div className={half(dir === -1)}><ChevronLeft size={40} strokeWidth={2.6} /></div>
            <div className={half(dir === 1)}><ChevronRight size={40} strokeWidth={2.6} /></div>
        </div>
    );
}

function JumpButton({ gameRef }) {
    const [on, setOn] = useState(false);
    const down = (e) => { e.preventDefault(); try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ } gameRef.current?.press('jump', true); setOn(true); };
    const up = () => { gameRef.current?.press('jump', false); setOn(false); };
    return (
        <button type="button" data-fx="off" aria-label="Jump" style={{ touchAction: 'none' }}
            onPointerDown={down} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up} onContextMenu={(e) => e.preventDefault()}
            className={`h-[84px] w-[84px] rounded-full flex flex-col items-center justify-center font-display font-extrabold text-xs border transition-transform ${on
                ? 'translate-y-[2px] bg-gradient-to-b from-amber-200 to-orange-500 border-amber-100 text-[#3a1600] shadow-[0_0_22px_rgba(255,160,60,0.55)]'
                : 'bg-gradient-to-b from-orange-400 to-orange-600 border-orange-200/60 text-white shadow-[inset_0_2px_0_rgba(255,255,255,0.45),0_6px_0_#9a3412,0_10px_20px_rgba(0,0,0,0.4)]'}`}>
            <ArrowUp size={30} strokeWidth={3} />JUMP
        </button>
    );
}

function Hearts({ n }) {
    return (
        <div className="flex items-center gap-0.5" aria-label={`${n} hearts`}>
            {Array.from({ length: MAX_HEARTS }, (_, i) => (
                <svg key={i} width="16" height="15" viewBox="0 0 8 7" style={{ imageRendering: 'pixelated' }}>
                    <path d="M1 0h2v1h2V0h2v1h1v3H7v1H6v1H5v1H3V6H2V5H1V4H0V1h1z" fill={i < n ? '#ff4f6a' : 'rgba(255,255,255,0.18)'} />
                    {i < n && <rect x="1" y="1" width="1" height="1" fill="#ffc0cc" />}
                </svg>
            ))}
        </div>
    );
}

export default function PixelRun() {
    const navigate = useNavigate();
    const areaRef = useRef(null);
    const canvasRef = useRef(null);
    const gameRef = useRef(null);
    const [box, setBox] = useState(() => ({ w: Math.min(window.innerWidth, 520), h: Math.max(240, window.innerHeight - 210), dpr: Math.min(2, window.devicePixelRatio || 1) }));
    const [ui, setUi] = useState(() => ({ phase: 'menu', hearts: MAX_HEARTS, coins: 0, total: 0, buddy: false, level: 0, bestAll: loadNum(BEST_KEY) }));
    const [prog, setProg] = useState(() => loadProgress());
    const [help, setHelp] = useState(() => !loadSeen());
    const helpRef = useRef(help);
    useEffect(() => { helpRef.current = help; }, [help]);

    useEffect(() => {
        const el = areaRef.current;
        if (!el || typeof ResizeObserver === 'undefined') return undefined;
        const ro = new ResizeObserver(([entry]) => {
            const r = entry.contentRect;
            const next = { w: Math.floor(r.width), h: Math.floor(r.height), dpr: Math.min(2, window.devicePixelRatio || 1) };
            setBox((b) => (b.w === next.w && b.h === next.h && b.dpr === next.dpr ? b : next));
        });
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    useEffect(() => {
        const cv = canvasRef.current;
        if (!cv || box.w < 10 || box.h < 10) return undefined;
        if (!gameRef.current) gameRef.current = new PixelRunGame();
        const g = gameRef.current;
        g.onUi = (patch) => {
            setUi((u) => ({ ...u, ...patch }));
            if (patch.prog) { setProg(patch.prog); setUi((u) => ({ ...u, bestAll: loadNum(BEST_KEY) })); }
        };
        g.pushHud();
        const devW = Math.round(box.w * box.dpr), devH = Math.round(box.h * box.dpr);
        cv.width = devW; cv.height = devH;
        const raw = devW / 232;
        let s = raw >= 2 ? Math.floor(raw) : Math.max(1, raw);
        // tall phones: zoom in (bigger pixels) rather than showing a sky that is mostly empty
        while (devH / s > LH + 48 && devW / (s + 1) >= 168) s += 1;
        g.setView(devW / s, devH / s, s);
        const ctx = cv.getContext('2d');
        let raf = 0;
        let last = performance.now();
        const frame = (now) => {
            const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
            last = now;
            g.update(dt);
            g.draw(ctx, devW, devH);
            raf = requestAnimationFrame(frame);
        };
        raf = requestAnimationFrame(frame);
        const onVis = () => { if (document.hidden) { g.releaseAll(); g.pause(); } else last = performance.now(); };
        document.addEventListener('visibilitychange', onVis);
        return () => { cancelAnimationFrame(raf); document.removeEventListener('visibilitychange', onVis); };
    }, [box]);

    useEffect(() => {
        const map = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Space: 'jump', ArrowUp: 'jump', KeyW: 'jump', KeyZ: 'jump' };
        const kd = (e) => {
            const g = gameRef.current;
            if (!g) return;
            if (e.code === 'KeyP' || e.code === 'Escape') { if (g.state === 'paused') g.resume(); else g.pause(); return; }
            const k = map[e.code];
            if (!k) return;
            e.preventDefault();
            if (e.repeat || helpRef.current) return;
            g.press(k, true);
        };
        const ku = (e) => { const k = map[e.code]; if (k) gameRef.current?.press(k, false); };
        const blur = () => gameRef.current?.releaseAll();
        window.addEventListener('keydown', kd);
        window.addEventListener('keyup', ku);
        window.addEventListener('blur', blur);
        return () => { window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); window.removeEventListener('blur', blur); };
    }, []);

    const goHome = () => navigate('/');
    const g = () => gameRef.current;
    const pick = (i) => g()?.startLevel(i);
    const openHelp = () => { g()?.pause(); setHelp(true); };
    const helpDone = () => { saveSeen(); setHelp(false); };
    const retry = () => { const gm = g(); if (gm) gm.startLevel(gm.idx); };
    const next = () => { const gm = g(); if (gm) gm.startLevel(gm.idx + 1); };
    const menu = () => g()?.toMenu();
    const playing = ui.phase === 'play';

    return (
        <div className="h-[100dvh] w-full overflow-hidden flex flex-col select-none text-white bg-[radial-gradient(ellipse_at_top,#7c2d12_0%,#3b1309_55%,#140604_100%)]">
            <header className="flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2 shrink-0 w-full max-w-[520px] mx-auto">
                <button type="button" onClick={goHome} aria-label="Back" className="h-11 w-11 grid place-items-center rounded-xl bg-white/10 border border-white/15 active:scale-95 transition-transform">
                    <ArrowLeft size={20} />
                </button>
                <div className="flex-1 min-w-0 pl-1">
                    <div className="font-display font-extrabold text-lg leading-tight truncate">Pixel Run{ui.phase !== 'menu' ? ` · ${ui.level + 1}` : ''}</div>
                    {ui.phase === 'menu'
                        ? <div className="text-[11px] font-semibold text-white/55 flex items-center gap-1"><Crown size={11} className="fill-amber-300 text-amber-400" /> Best {ui.bestAll}</div>
                        : (
                            <div className="flex items-center gap-2 text-[12px] font-bold">
                                <Hearts n={ui.hearts} />
                                <span className="text-amber-200">🪙 {ui.coins}/{ui.total}</span>
                                {ui.buddy && <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={SPRING}>🐤</motion.span>}
                            </div>
                        )}
                </div>
                <button type="button" onClick={openHelp} aria-label="How to play" className="h-11 w-11 grid place-items-center rounded-xl bg-white/10 border border-white/15 active:scale-95 transition-transform">
                    <HelpCircle size={20} />
                </button>
                {playing && !help && (
                    <button type="button" onClick={() => g()?.pause()} aria-label="Pause" className="h-11 w-11 grid place-items-center rounded-xl bg-white/10 border border-white/15 active:scale-95 transition-transform">
                        <Pause size={20} />
                    </button>
                )}
            </header>

            <div className="relative flex-1 min-h-0 w-full max-w-[520px] mx-auto">
                <div ref={areaRef} className="absolute inset-0 overflow-hidden border-y border-white/10">
                    <canvas ref={canvasRef} className="block" style={{ width: box.w, height: box.h, touchAction: 'none', imageRendering: 'pixelated' }} />
                </div>
                <Overlay ui={ui} help={help} prog={prog} onPick={pick} onResume={() => g()?.resume()} onHome={goHome} onHelpDone={helpDone}
                    onMenu={menu} onRetry={retry} onNext={next} />
            </div>

            <div className="shrink-0 w-full max-w-[520px] mx-auto flex items-center justify-between gap-3 px-4 pt-3 pb-[max(env(safe-area-inset-bottom),14px)]">
                <DPad gameRef={gameRef} />
                <JumpButton gameRef={gameRef} />
            </div>
        </div>
    );
}
