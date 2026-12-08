import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Pause, Play, RotateCcw, House, Zap, Hand, Crown, HelpCircle, Sparkles, Target, Shield } from 'lucide-react';
import { playSound, shake } from '../utils/audio';
import { reportGame } from '../utils/rewards';

// ── Star Defender: hold the line against marching alien formations ──
const LW = 160;
const COLS = 8;
const ROWS = 5;
const SX = 16;           // formation column spacing
const SY = 12;           // formation row spacing
const AW = 11;           // widest alien
const FORM_W = (COLS - 1) * SX + AW;
const BW = 18;           // bunker size in cells
const BH = 12;
const BEST_KEY = 'sv_stardef_best';
const SEEN_KEY = 'sv_seen_stardefender';
const NOVA_KILLS = 14;   // twist: kills charge a Nova wave that wipes the lowest alien row
const NOVA_C = '#7df9ff';

// Original pixel sprites (two animation frames each)
const ORB = [[
    '..XXXXX..',
    '.XXXXXXX.',
    'XX..X..XX',
    'XX.XXX.XX',
    'XX..X..XX',
    '.XXXXXXX.',
    '..X.X.X..',
    '.X..X..X.',
], [
    '..XXXXX..',
    '.XXXXXXX.',
    'XX..X..XX',
    'XX.XXX.XX',
    'XX..X..XX',
    '.XXXXXXX.',
    '.X..X..X.',
    '..X.X.X..',
]];
const BEETLE = [[
    '.X.......X.',
    '..X.XXX.X..',
    '..XXXXXXX..',
    '.XXX.X.XXX.',
    'XXXXXXXXXXX',
    '.XXXXXXXXX.',
    'X.X.X.X.X.X',
    '.X.......X.',
], [
    '.X.......X.',
    '..X.XXX.X..',
    '..XXXXXXX..',
    '.XXX.X.XXX.',
    'XXXXXXXXXXX',
    '.XXXXXXXXX.',
    '.X.X.X.X.X.',
    'X.........X',
]];
const BLOB = [[
    '...XXXXX...',
    '.XXXXXXXXX.',
    'XXX.XXX.XXX',
    'XXXXXXXXXXX',
    'XX.XXXXX.XX',
    'XXX.....XXX',
    '.XX.XXX.XX.',
    'XX.......XX',
], [
    '...XXXXX...',
    '.XXXXXXXXX.',
    'XXX.XXX.XXX',
    'XXXXXXXXXXX',
    'XX.XXXXX.XX',
    '.XX.....XX.',
    'XX.XXXXX.XX',
    '.X.......X.',
]];
const SHIP = [
    '......X......',
    '.....XXX.....',
    '.....XXX.....',
    '...X.XXX.X...',
    '..XXXXXXXXX..',
    '.XXXX.X.XXXX.',
    'XXXXXXXXXXXXX',
    'XX..XX.XX..XX',
];
const SAUCER = [
    '.....XXXXXX.....',
    '...XXXXXXXXXX...',
    '..XXXXXXXXXXXX..',
    '.XX.XX.XX.XX.XX.',
    'XXXXXXXXXXXXXXXX',
    '..XXX..XX..XXX..',
    '...X........X...',
];
const KINDS = {
    a: { rows: ORB, color: '#ff6ad5', pts: 30 },
    b: { rows: BEETLE, color: '#5ef2ff', pts: 20 },
    c: { rows: BLOB, color: '#8dff6a', pts: 10 },
};
const ROW_KIND = ['a', 'b', 'b', 'c', 'c'];
const SHIP_C = '#ffe66d';
const SAUCER_C = '#ff4d5e';
const BUNKER_C = '#5dff8f';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const readBest = () => {
    try { return Math.max(0, parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0); } catch { return 0; }
};
const saveBest = (n) => {
    try { localStorage.setItem(BEST_KEY, String(n)); } catch { /* storage blocked */ }
};

// ── geometry helpers ────────────────────────────────────────────
const shipY = (g) => g.LH - 17;
const kindW = (k) => KINDS[k].rows[0][0].length;
const alienX = (g, a) => g.fx + a.c * SX + (AW - kindW(a.k)) / 2;
const alienY = (g, a) => g.fy + a.r * SY;

function makeBunkerCells(cells = new Uint8Array(BW * BH)) {
    for (let y = 0; y < BH; y++) {
        for (let x = 0; x < BW; x++) {
            let on = true;
            if (y < 3 && (x < 3 - y || x > BW - 1 - (3 - y))) on = false;
            if (y >= 8 && x >= 5 && x <= 12) on = false;
            if (y === 7 && x >= 6 && x <= 11) on = false;
            cells[y * BW + x] = on ? 1 : 0;
        }
    }
    return cells;
}

function makeBunkers(LH) {
    const out = [];
    const gap = (LW - 28 - BW) / 3;
    for (let i = 0; i < 4; i++) {
        out.push({ x: Math.round(14 + i * gap), y: Math.round(LH - 46), cells: makeBunkerCells(), dirty: true, cv: null, S: 0 });
    }
    return out;
}

const INTACT_BUNKER_CELLS = makeBunkerCells().reduce((acc, v) => acc + v, 0);

function bunkerDamageCount(g) {
    let intact = 0;
    for (const bk of g.bunkers) {
        for (let i = 0; i < bk.cells.length; i++) intact += bk.cells[i];
    }
    return Math.max(0, g.bunkers.length * INTACT_BUNKER_CELLS - intact);
}

function repairBunkers(g) {
    let repaired = 0;
    const ref = makeBunkerCells();
    for (const bk of g.bunkers) {
        let bkRepaired = 0;
        for (let i = 0; i < bk.cells.length; i++) {
            if (ref[i] && !bk.cells[i]) bkRepaired += 1;
            bk.cells[i] = ref[i];
        }
        if (bkRepaired > 0) {
            bk.dirty = true;
            repaired += bkRepaired;
            sparks(g, bk.x + BW / 2, bk.y + BH / 2, BUNKER_C, 8);
        }
    }
    return repaired;
}

function makeStars(LH) {
    const s = [];
    for (let i = 0; i < 60; i++) {
        const layer = Math.random() < 0.25 ? 2 : Math.random() < 0.5 ? 1 : 0;
        s.push({ x: Math.random() * LW, y: Math.random() * LH, ph: Math.random() * 6.3, sp: 0.6 + Math.random() * 1.6, big: layer === 2, v: [2.5, 5, 9][layer] });
    }
    return s;
}

function setupWave(g) {
    g.aliens = [];
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) g.aliens.push({ r, c, k: ROW_KIND[r], alive: true });
    g.alive = COLS * ROWS;
    g.fx = Math.round((LW - FORM_W) / 2);
    g.fy = 24 + Math.min(g.wave - 1, 6) * 4;
    g.dir = 1;
    g.stepT = 0;
    g.bunkers = makeBunkers(g.LH);
    g.ab = [];
    g.pb = [];
    g.fireT = 1.6;
}

function makeGame(LH, demo) {
    const g = {
        LH, demo, score: 0, lives: 3, wave: 1, frame: 0, aliens: [], alive: 0, fx: 0, fy: 0, dir: 1, stepT: 0,
        pb: [], ab: [], drops: [], parts: [], pops: [], bunkers: [], stars: makeStars(LH),
        saucer: null, saucerT: demo ? 4 : 14 + Math.random() * 8,
        ship: { x: LW / 2, target: LW / 2 }, fireCd: 0.5, fireT: 1.6, dead: 0, inv: 0, spreadT: 0,
        hitstop: 0, invaded: false,
        state: 'play', waveT: 0, nextLife: 1500, firing: false, keyFire: false, keys: 0, auto: true, banner: '', bannerT: 0,
        nova: 0, novaWave: null, novaReq: false, kills: 0, novas: 0,
    };
    setupWave(g);
    if (!demo) { g.banner = 'WAVE 1'; g.bannerT = 1.4; }
    return g;
}

// explode a sprite into its own pixels
function shatter(g, rows, x, y, color, power) {
    const h = rows.length, w = rows[0].length;
    for (let ry = 0; ry < h; ry++) {
        for (let rx = 0; rx < w; rx++) {
            if (rows[ry][rx] !== 'X') continue;
            const dx = rx - w / 2 + 0.5 + (Math.random() - 0.5), dy = ry - h / 2 + 0.5 + (Math.random() - 0.5);
            const d = Math.hypot(dx, dy) || 1;
            const s = power * (0.5 + Math.random());
            const life = 0.45 + Math.random() * 0.45;
            g.parts.push({ x: x + rx, y: y + ry, vx: (dx / d) * s, vy: (dy / d) * s - 6, life, max: life, color });
        }
    }
    if (g.parts.length > 700) g.parts.splice(0, g.parts.length - 700);
}
function sparks(g, x, y, color, n) {
    for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, s = 20 + Math.random() * 40, life = 0.2 + Math.random() * 0.25;
        g.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life, max: life, color });
    }
}

// erode bunker cells along a vertical bullet path; true when something was hit
function bunkerHit(g, x, y0, y1) {
    for (const bk of g.bunkers) {
        if (x < bk.x || x >= bk.x + BW) continue;
        const lo = Math.min(y0, y1), hi = Math.max(y0, y1);
        if (hi < bk.y || lo >= bk.y + BH) continue;
        const cx = Math.floor(x - bk.x);
        const step = y1 >= y0 ? 1 : -1;
        const n = Math.ceil(Math.abs(y1 - y0)) + 1;
        for (let i = 0; i < n; i++) {
            const y = y0 + i * step;
            const cy = Math.floor(y - bk.y);
            if (cy < 0 || cy >= BH) continue;
            if (bk.cells[cy * BW + cx]) {
                bk.dirty = true;
                for (let dy = -2; dy <= 2; dy++) {
                    for (let dx = -2; dx <= 2; dx++) {
                        const xx = cx + dx, yy = cy + dy;
                        if (xx < 0 || yy < 0 || xx >= BW || yy >= BH) continue;
                        const d2 = dx * dx + dy * dy;
                        if (d2 <= 1 || (d2 <= 5 && Math.random() < 0.6)) bk.cells[yy * BW + xx] = 0;
                    }
                }
                sparks(g, x, bk.y + cy, BUNKER_C, 4);
                return true;
            }
        }
    }
    return false;
}

function killPlayer(g, ev) {
    if (g.dead > 0 || g.inv > 0) return;
    g.lives -= 1;
    g.dead = 1.4;
    g.ab = [];
    shatter(g, SHIP, g.ship.x - 6.5, shipY(g), SHIP_C, 55);
    shatter(g, SHIP, g.ship.x - 6.5, shipY(g), '#ff8a3d', 30);
    ev.push('die');
}

function update(g, dt, ev) {
    const sy = shipY(g);
    // ── timers / particles / popups
    for (let i = g.parts.length - 1; i >= 0; i--) {
        const q = g.parts[i];
        q.x += q.vx * dt; q.y += q.vy * dt;
        const d = Math.pow(0.96, dt * 60); q.vx *= d; q.vy = q.vy * d + 14 * dt;
        q.life -= dt;
        if (q.life <= 0) g.parts.splice(i, 1);
    }
    for (let i = g.pops.length - 1; i >= 0; i--) { g.pops[i].t -= dt; g.pops[i].y -= 10 * dt; if (g.pops[i].t <= 0) g.pops.splice(i, 1); }
    if (g.bannerT > 0) g.bannerT -= dt;
    for (const st of g.stars) { st.y += st.v * dt; if (st.y > g.LH) { st.y -= g.LH; st.x = Math.random() * LW; } }

    // ── nova: an energy wave rises from the ship and wipes the lowest living row
    if (g.novaReq) {
        g.novaReq = false;
        if (!g.demo && g.nova >= NOVA_KILLS && !g.novaWave && g.state === 'play' && g.dead <= 0 && g.alive > 0) {
            let row = -1;
            for (const a of g.aliens) if (a.alive) row = Math.max(row, a.r);
            g.nova = 0;
            g.novas += 1;
            g.novaWave = { y: sy, row, done: false };
            ev.push('nova');
        }
    }
    if (g.novaWave) {
        const w = g.novaWave;
        w.y -= 230 * dt;
        for (let i = g.ab.length - 1; i >= 0; i--) if (g.ab[i].y + 4 > w.y) { sparks(g, g.ab[i].x, g.ab[i].y, NOVA_C, 4); g.ab.splice(i, 1); }
        if (!w.done && w.y <= g.fy + w.row * SY + 8) {
            w.done = true;
            let n = 0;
            for (const a of g.aliens) {
                if (!a.alive || a.r !== w.row) continue;
                a.alive = false; g.alive -= 1; n += 1;
                const K = KINDS[a.k], ax = alienX(g, a), ay = alienY(g, a);
                g.score += K.pts;
                shatter(g, K.rows[g.frame], ax, ay, K.color, 48);
                g.pops.push({ x: ax + kindW(a.k) / 2, y: ay, text: `+${K.pts}`, t: 0.7, color: NOVA_C, small: true });
            }
            if (n) {
                g.hitstop = Math.max(g.hitstop, 0.04);
                ev.push('novaHit');
            }
        }
        if (w.y < -10) g.novaWave = null;
    }

    // ── player ship
    if (!g.demo) {
        if (g.keys) g.ship.target = clamp(g.ship.target + g.keys * 130 * dt, 7, LW - 7);
        g.ship.x = clamp(g.ship.x + (g.ship.target - g.ship.x) * Math.min(1, dt * 22), 7, LW - 7);
        if (g.inv > 0) g.inv -= dt;
        if (g.dead > 0) {
            g.dead -= dt;
            if (g.dead <= 0) {
                if (g.lives <= 0) { g.state = 'over'; ev.push('over'); return; }
                g.inv = 1.8;
            }
        }
        if (g.spreadT > 0 && g.state === 'play' && g.dead <= 0) g.spreadT = Math.max(0, g.spreadT - dt);
        g.fireCd -= dt;
        const wantFire = g.auto || g.firing || g.keyFire;
        const spread = g.spreadT > 0;
        const canFire = spread ? g.pb.length <= 3 : g.pb.length < 2;
        if (wantFire && g.fireCd <= 0 && g.dead <= 0 && g.state === 'play' && canFire) {
            if (spread) {
                g.pb.push(
                    { x: g.ship.x - 0.5, y: sy - 4, vx: 0, spread: true },
                    { x: g.ship.x - 2, y: sy - 3, vx: -42, spread: true },
                    { x: g.ship.x + 1, y: sy - 3, vx: 42, spread: true },
                );
                g.fireCd = 0.36;
            } else {
                g.pb.push({ x: g.ship.x - 0.5, y: sy - 4, vx: 0 });
                g.fireCd = 0.4;
            }
            ev.push('shoot');
        }
    }

    // ── wave transition
    if (g.state === 'wave') {
        g.waveT -= dt;
        if (g.waveT <= 0) { setupWave(g); g.state = 'play'; }
    }

    // ── formation march (step based, faster as it thins out)
    if (g.state === 'play' && g.alive > 0) {
        const base = Math.max(0.16, 0.62 - (g.wave - 1) * 0.06);
        const interval = 0.045 + base * Math.pow(g.alive / (COLS * ROWS), 0.9);
        g.stepT += dt;
        if (g.stepT >= interval) {
            g.stepT = 0;
            let minX = Infinity, maxX = -Infinity, maxY = 0;
            for (const a of g.aliens) {
                if (!a.alive) continue;
                const x = alienX(g, a);
                minX = Math.min(minX, x);
                maxX = Math.max(maxX, x + kindW(a.k));
                maxY = Math.max(maxY, alienY(g, a) + 8);
            }
            const dx = 2 * g.dir;
            if ((g.dir > 0 && maxX + dx > LW - 3) || (g.dir < 0 && minX + dx < 3)) { g.fy += 5; g.dir = -g.dir; maxY += 5; } else g.fx += dx;
            g.frame ^= 1;
            if (!g.demo) ev.push('step');
            // aliens chew through bunkers they touch
            for (const a of g.aliens) {
                if (!a.alive) continue;
                const ax = alienX(g, a), ay = alienY(g, a), w = kindW(a.k);
                for (const bk of g.bunkers) {
                    if (ax + w <= bk.x || ax >= bk.x + BW || ay + 8 <= bk.y || ay >= bk.y + BH) continue;
                    bk.dirty = true;
                    for (let y = Math.max(0, Math.floor(ay - bk.y)); y < Math.min(BH, Math.ceil(ay + 8 - bk.y)); y++)
                        for (let x = Math.max(0, Math.floor(ax - bk.x)); x < Math.min(BW, Math.ceil(ax + w - bk.x)); x++) bk.cells[y * BW + x] = 0;
                }
            }
            if (maxY >= sy) {
                if (g.demo) { setupWave(g); }
                else if (!g.invaded) {
                    g.invaded = true;
                    g.lives = 1;
                    g.inv = 0;
                    g.dead = 0;
                    killPlayer(g, ev);
                    g.lives = 0;
                    g.banner = 'INVADED!';
                    g.bannerT = 1.6;
                    ev.push('invaded');
                }
            }
        }

        // ── aliens fire back
        if (!g.demo) {
            g.fireT -= dt;
            if (g.fireT <= 0 && g.dead <= 0 && g.ab.length < 2 + Math.min(4, g.wave)) {
                g.fireT = (0.55 + Math.random() * 0.9) / (1 + (g.wave - 1) * 0.18);
                const bottoms = [];
                for (let c = 0; c < COLS; c++) {
                    let pick = null;
                    for (const a of g.aliens) if (a.alive && a.c === c && (!pick || a.r > pick.r)) pick = a;
                    if (pick) bottoms.push(pick);
                }
                if (bottoms.length) {
                    let a;
                    if (Math.random() < 0.45) a = bottoms.reduce((m, q) => (Math.abs(alienX(g, q) + 5 - g.ship.x) < Math.abs(alienX(g, m) + 5 - g.ship.x) ? q : m));
                    else a = bottoms[Math.floor(Math.random() * bottoms.length)];
                    g.ab.push({ x: alienX(g, a) + kindW(a.k) / 2 - 0.5, y: alienY(g, a) + 8, vy: 62 + g.wave * 5 + Math.random() * 20, kind: Math.random() < 0.5 ? 0 : 1, t: 0 });
                }
            }
        }
    }

    // ── bonus saucer
    g.saucerT -= dt;
    if (!g.saucer && g.saucerT <= 0 && g.state === 'play') {
        const left = Math.random() < 0.5;
        g.saucer = { x: left ? -16 : LW, vx: left ? 34 : -34, y: 9 };
        g.saucerT = 16 + Math.random() * 10;
        if (!g.demo) ev.push('saucer');
    }
    if (g.saucer) {
        g.saucer.x += g.saucer.vx * dt;
        if (g.saucer.x < -20 || g.saucer.x > LW + 4) g.saucer = null;
    }

    // ── player bullets
    for (let i = g.pb.length - 1; i >= 0; i--) {
        const b = g.pb[i];
        const y0 = b.y;
        b.x += (b.vx || 0) * dt;
        b.y -= 210 * dt;
        let hit = false;
        if (bunkerHit(g, b.x + 0.5, y0 + 4, b.y)) hit = true;
        if (!hit) {
            for (const a of g.aliens) {
                if (!a.alive) continue;
                const ax = alienX(g, a), ay = alienY(g, a), w = kindW(a.k);
                if (b.x + 1 > ax && b.x < ax + w && b.y < ay + 8 && y0 + 4 > ay) {
                    a.alive = false;
                    g.alive -= 1;
                    const K = KINDS[a.k];
                    g.score += K.pts;
                    g.kills += 1;
                    if (g.nova < NOVA_KILLS) { g.nova += 1; if (g.nova === NOVA_KILLS) ev.push('novaReady'); }
                    shatter(g, K.rows[g.frame], ax, ay, K.color, 38);
                    g.pops.push({ x: ax + w / 2, y: ay, text: `+${K.pts}`, t: 0.6, color: K.color, small: true });
                    ev.push('kill');
                    hit = true;
                    break;
                }
            }
        }
        if (!hit && g.saucer) {
            const s = g.saucer;
            if (b.x + 1 > s.x && b.x < s.x + 16 && b.y < s.y + 7 && y0 + 4 > s.y) {
                const pts = [50, 100, 150, 300][Math.floor(Math.random() * 4)];
                g.score += pts;
                shatter(g, SAUCER, s.x, s.y, SAUCER_C, 45);
                g.pops.push({ x: s.x + 8, y: s.y + 4, text: `+${pts}`, t: 1.1, color: '#ffd36e' });
                if (!g.demo) {
                    g.hitstop = Math.max(g.hitstop, 0.04);
                    if (Math.random() < 0.75) {
                        const dmg = bunkerDamageCount(g);
                        const kind = dmg > 8 && Math.random() < 0.45 ? 'repair' : 'spread';
                        g.drops.push({ x: clamp(s.x + 8, 12, LW - 12), y: s.y + 4, vy: 40, kind, t: 0 });
                    }
                }
                g.saucer = null;
                ev.push('bonus');
                hit = true;
            }
        }
        if (!hit) {
            for (let j = g.ab.length - 1; j >= 0; j--) {
                const q = g.ab[j];
                if (Math.abs(q.x - b.x) < 2 && q.y + 4 > b.y && q.y < y0 + 4) {
                    sparks(g, b.x, b.y, '#ffffff', 8);
                    g.ab.splice(j, 1);
                    hit = true;
                    break;
                }
            }
        }
        if (hit || b.y < -6 || b.x < -4 || b.x > LW + 4) g.pb.splice(i, 1);
    }

    // ── saucer power-up drops
    for (let i = g.drops.length - 1; i >= 0; i--) {
        const d = g.drops[i];
        d.y += d.vy * dt;
        d.t += dt;
        if (!g.demo && g.dead <= 0 && g.state === 'play' && Math.abs(d.x - g.ship.x) < 9.5 && d.y + 3.5 > sy && d.y - 3.5 < sy + 9) {
            if (d.kind === 'spread') {
                g.spreadT = 10;
                g.pops.push({ x: g.ship.x, y: sy - 8, text: 'TRIPLE SHOT!', t: 1.1, color: NOVA_C });
                sparks(g, g.ship.x, sy + 2, NOVA_C, 14);
            } else {
                const fixed = repairBunkers(g);
                if (fixed === 0) g.score += 100;
                g.pops.push({ x: g.ship.x, y: sy - 8, text: fixed > 0 ? 'SHIELD REPAIR!' : 'SHIELD +100', t: 1.1, color: BUNKER_C });
                sparks(g, g.ship.x, sy + 2, BUNKER_C, 14);
            }
            ev.push('powerup');
            g.drops.splice(i, 1);
            continue;
        }
        if (d.y > g.LH + 6) g.drops.splice(i, 1);
    }

    // ── alien bullets
    for (let i = g.ab.length - 1; i >= 0; i--) {
        const q = g.ab[i];
        const y0 = q.y;
        q.y += q.vy * dt;
        q.t += dt;
        let hit = bunkerHit(g, q.x + 0.5, y0, q.y + 4);
        if (!hit && g.dead <= 0 && g.inv <= 0 && !g.demo) {
            if (q.x + 1 > g.ship.x - 5.5 && q.x < g.ship.x + 5.5 && q.y + 4 > sy + 2 && q.y < sy + 8) {
                killPlayer(g, ev);
                hit = true;
            }
        }
        if (hit || q.y > g.LH) g.ab.splice(i, 1);
    }

    // ── bonus life, wave cleared
    if (!g.demo && g.score >= g.nextLife) {
        g.nextLife += 3000;
        if (g.lives < 5) { g.lives += 1; ev.push('life'); g.pops.push({ x: LW / 2, y: sy - 12, text: '1UP', t: 1.2, color: SHIP_C }); }
    }
    if (g.state === 'play' && g.alive <= 0) {
        if (g.demo) setupWave(g);
        else {
            g.state = 'wave';
            g.wave += 1;
            g.waveT = 1.9;
            g.ab = [];
            g.novaWave = null;
            g.banner = `WAVE ${g.wave}`;
            g.bannerT = 1.9;
            ev.push('wave');
        }
    }
}

// ── sprite cache (pre-rendered with phosphor glow) ──────────────
function makeSprite(rows, color, S, glow) {
    const w = rows[0].length, h = rows.length;
    const pad = Math.ceil(glow * 1.5);
    const base = document.createElement('canvas');
    base.width = Math.ceil(w * S) + pad * 2;
    base.height = Math.ceil(h * S) + pad * 2;
    const bc = base.getContext('2d');
    bc.fillStyle = color;
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            if (rows[y][x] !== 'X') continue;
            const x0 = Math.round(x * S), y0 = Math.round(y * S);
            bc.fillRect(pad + x0, pad + y0, Math.round((x + 1) * S) - x0, Math.round((y + 1) * S) - y0);
        }
    }
    // light top edge for a glossy pixel look
    bc.globalCompositeOperation = 'source-atop';
    bc.fillStyle = 'rgba(255,255,255,0.28)';
    bc.fillRect(0, 0, base.width, pad + Math.round(S * 1.5));
    const out = document.createElement('canvas');
    out.width = base.width;
    out.height = base.height;
    const oc = out.getContext('2d');
    oc.shadowColor = color;
    oc.shadowBlur = glow;
    oc.drawImage(base, 0, 0);
    oc.shadowBlur = 0;
    oc.drawImage(base, 0, 0);
    return { cv: out, pad };
}
function glowSprite(px, rgb, a) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = Math.max(4, Math.round(px));
    const x = cv.getContext('2d');
    const m = cv.width / 2;
    const rg = x.createRadialGradient(m, m, 0, m, m, m);
    rg.addColorStop(0, `rgba(${rgb},${a})`); rg.addColorStop(0.35, `rgba(${rgb},${a * 0.4})`); rg.addColorStop(1, `rgba(${rgb},0)`);
    x.fillStyle = rg; x.fillRect(0, 0, cv.width, cv.height);
    return cv;
}
function buildSprites(S, dpr, LH) {
    const glow = 5 * dpr;
    const sp = {};
    for (const k of Object.keys(KINDS)) sp[k] = KINDS[k].rows.map((r) => makeSprite(r, KINDS[k].color, S, glow));
    sp.ship = makeSprite(SHIP, SHIP_C, S, glow);
    sp.saucer = makeSprite(SAUCER, SAUCER_C, S, glow * 1.4);
    sp.glowWhite = glowSprite(10 * S, '255,255,255', 0.6);
    sp.glowPink = glowSprite(10 * S, '255,157,240', 0.6);
    sp.glowGold = glowSprite(10 * S, '255,210,122', 0.6);
    sp.glowNova = glowSprite(24 * S, '125,249,255', 0.9);
    sp.glowShip = glowSprite(26 * S, '255,230,109', 0.35);
    // deep-space backdrop: gradient + two soft nebulae, painted once
    const bg = document.createElement('canvas');
    bg.width = Math.round(LW * S); bg.height = Math.round(LH * S);
    const x = bg.getContext('2d');
    const lg = x.createLinearGradient(0, 0, 0, bg.height);
    lg.addColorStop(0, '#060318'); lg.addColorStop(0.6, '#02040a'); lg.addColorStop(1, '#050a12');
    x.fillStyle = lg; x.fillRect(0, 0, bg.width, bg.height);
    for (const [cx, cy, r, rgb] of [[0.2, 0.22, 0.75, '255,106,213'], [0.85, 0.55, 0.65, '94,242,255']]) {
        const rg = x.createRadialGradient(cx * bg.width, cy * bg.height, 0, cx * bg.width, cy * bg.height, r * bg.width);
        rg.addColorStop(0, `rgba(${rgb},0.09)`); rg.addColorStop(1, `rgba(${rgb},0)`);
        x.fillStyle = rg; x.fillRect(0, 0, bg.width, bg.height);
    }
    sp.bg = bg;
    return sp;
}
// each bunker is cached on its own little canvas and repainted only when it takes damage
function bunkerCanvas(bk, S, dpr) {
    const pad = Math.ceil(5 * dpr);
    if (!bk.cv || bk.S !== S) {
        bk.cv = document.createElement('canvas');
        bk.cv.width = Math.ceil(BW * S) + pad * 2; bk.cv.height = Math.ceil(BH * S) + pad * 2;
        bk.S = S; bk.dirty = true;
    }
    if (bk.dirty) {
        const x = bk.cv.getContext('2d');
        x.clearRect(0, 0, bk.cv.width, bk.cv.height);
        x.fillStyle = BUNKER_C; x.shadowColor = BUNKER_C; x.shadowBlur = 4 * dpr;
        for (let y = 0; y < BH; y++) {
            let cx = 0;
            while (cx < BW) {
                if (!bk.cells[y * BW + cx]) { cx++; continue; }
                const start = cx;
                while (cx < BW && bk.cells[y * BW + cx]) cx++;
                const x0 = Math.round(start * S), y0 = Math.round(y * S);
                x.fillRect(pad + x0, pad + y0, Math.round(cx * S) - x0, Math.max(1, Math.round((y + 1) * S) - y0));
            }
        }
        x.shadowBlur = 0;
        x.globalCompositeOperation = 'source-atop';
        x.fillStyle = 'rgba(255,255,255,0.18)'; x.fillRect(0, 0, bk.cv.width, pad + Math.round(S * 2));
        x.globalCompositeOperation = 'source-over';
        bk.dirty = false;
    }
    return { cv: bk.cv, pad };
}

function draw(ctx, g, view, sprites, time) {
    const { S, dpr } = view;
    const LH = g.LH;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(sprites.bg, 0, 0, ctx.canvas.width, ctx.canvas.height);
    const R = (x, y, w, h) => {
        const x0 = Math.round(x * S), y0 = Math.round(y * S);
        ctx.fillRect(x0, y0, Math.max(1, Math.round((x + w) * S) - x0), Math.max(1, Math.round((y + h) * S) - y0));
    };
    const spr = (s, x, y) => ctx.drawImage(s.cv, Math.round(x * S) - s.pad, Math.round(y * S) - s.pad);
    const glow = (cv, cx, cy, w, h = w) => ctx.drawImage(cv, cx * S - (w * S) / 2, cy * S - (h * S) / 2, w * S, h * S);

    // parallax starfield drifting down
    for (const st of g.stars) {
        ctx.globalAlpha = (st.big ? 0.35 : 0.16) + 0.3 * (0.5 + 0.5 * Math.sin(time * st.sp + st.ph));
        ctx.fillStyle = st.big ? '#d6ecff' : '#8fa8d8';
        if (st.big) R(st.x, st.y, 1, 1.6); else R(st.x, st.y, 0.5, 0.5);
    }
    ctx.globalAlpha = 1;

    // ground line
    ctx.fillStyle = 'rgba(93,255,143,0.55)';
    R(2, LH - 5, LW - 4, 0.6);

    // bunkers (cached, repainted only on damage)
    for (const bk of g.bunkers) {
        const b = bunkerCanvas(bk, S, dpr);
        ctx.drawImage(b.cv, Math.round(bk.x * S) - b.pad, Math.round(bk.y * S) - b.pad);
    }

    // aliens (gentle bob between march steps)
    for (const a of g.aliens) if (a.alive) spr(sprites[a.k][g.frame], alienX(g, a), alienY(g, a));
    if (g.saucer) spr(sprites.saucer, g.saucer.x, g.saucer.y);

    // bullets & power-up drops: additive glow blits, then crisp cores
    ctx.globalCompositeOperation = 'lighter';
    for (const b of g.pb) glow(b.spread ? sprites.glowGold : sprites.glowWhite, b.x + 0.5, b.y + 2, 7, 10);
    for (const q of g.ab) glow(q.kind ? sprites.glowGold : sprites.glowPink, q.x + 0.5, q.y + 2, 7, 10);
    for (const d of g.drops) glow(d.kind === 'spread' ? sprites.glowGold : sprites.glowWhite, d.x, d.y, 12, 12);
    if (!g.demo && g.dead <= 0) glow(sprites.glowShip, g.ship.x, shipY(g) + 4, 26, 16);
    ctx.globalCompositeOperation = 'source-over';
    for (const d of g.drops) {
        const col = d.kind === 'spread' ? '#7df9ff' : BUNKER_C;
        const pulse = 0.8 + 0.2 * Math.sin(d.t * 10);
        ctx.globalAlpha = pulse;
        ctx.fillStyle = '#07101f';
        R(d.x - 3.5, d.y - 3.5, 7, 7);
        ctx.fillStyle = col;
        R(d.x - 3.5, d.y - 3.5, 7, 0.8); R(d.x - 3.5, d.y + 2.7, 7, 0.8);
        R(d.x - 3.5, d.y - 3.5, 0.8, 7); R(d.x + 2.7, d.y - 3.5, 0.8, 7);
        if (d.kind === 'spread') {
            R(d.x - 1.8, d.y - 1.5, 0.9, 3); R(d.x - 0.45, d.y - 2, 0.9, 3.5); R(d.x + 0.9, d.y - 1.5, 0.9, 3);
        } else {
            R(d.x - 0.5, d.y - 2, 1, 4); R(d.x - 2, d.y - 0.5, 4, 1);
        }
        ctx.globalAlpha = 1;
    }
    for (const b of g.pb) {
        ctx.fillStyle = b.spread ? '#9dfcff' : '#ffffff';
        R(b.x, b.y, 1, 4);
    }
    for (const q of g.ab) {
        const col = q.kind ? '#ffd27a' : '#ff9df0';
        ctx.fillStyle = col;
        if (q.kind === 0) {
            const o = Math.floor(q.t * 14) % 2 ? 0.6 : -0.6;
            R(q.x + o, q.y, 1, 1.4); R(q.x - o, q.y + 1.4, 1, 1.4); R(q.x + o, q.y + 2.8, 1, 1.4);
        } else {
            R(q.x, q.y, 1, 4);
            const cy = Math.floor(q.t * 12) % 3;
            R(q.x - 1, q.y + cy + 0.5, 3, 0.8);
        }
    }

    // player
    if (!g.demo && g.dead <= 0 && !(g.inv > 0 && Math.floor(time * 12) % 2)) {
        spr(sprites.ship, g.ship.x - 6.5, shipY(g));
        // engine flicker
        ctx.fillStyle = Math.floor(time * 30) % 2 ? '#ff9d3d' : '#ffe66d';
        R(g.ship.x - 2.5, shipY(g) + 8, 1, 1 + (Math.floor(time * 24) % 2));
        R(g.ship.x + 1.5, shipY(g) + 8, 1, 1 + (Math.floor(time * 24 + 1) % 2));
    }

    // nova wave
    if (g.novaWave) {
        const w = g.novaWave;
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.9;
        glow(sprites.glowNova, LW / 2, w.y, LW * 1.6, 26);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = '#e9feff';
        R(0, w.y - 0.5, LW, 1);
    }

    // pixel debris
    ctx.globalCompositeOperation = 'lighter';
    for (const q of g.parts) {
        ctx.globalAlpha = Math.max(0, q.life / q.max);
        ctx.fillStyle = q.color;
        R(q.x, q.y, 1, 1);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    // text: popups + banner (outlined, no per-frame shadow blur)
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    for (const p of g.pops) {
        ctx.globalAlpha = Math.min(1, p.t * 2.5);
        ctx.font = `900 ${Math.round((p.small ? 4.5 : 6) * S)}px ui-monospace, Menlo, Consolas, monospace`;
        ctx.strokeStyle = 'rgba(2,4,10,0.85)'; ctx.lineWidth = 1.6 * S;
        ctx.strokeText(p.text, p.x * S, p.y * S);
        ctx.fillStyle = p.color;
        ctx.fillText(p.text, p.x * S, p.y * S);
    }
    ctx.globalAlpha = 1;
    if (!g.demo && g.bannerT > 0 && g.banner) {
        const invaded = g.banner === 'INVADED!';
        ctx.globalAlpha = Math.min(1, g.bannerT * 3);
        ctx.font = `900 ${Math.round(12 * S)}px ui-monospace, Menlo, Consolas, monospace`;
        const X = (LW / 2) * S, Y = (LH * 0.55) * S;
        ctx.strokeStyle = invaded ? 'rgba(255,77,94,0.45)' : 'rgba(94,242,255,0.3)'; ctx.lineWidth = 6 * S; ctx.strokeText(g.banner, X, Y, LW * S - 16);
        ctx.strokeStyle = 'rgba(2,4,10,0.9)'; ctx.lineWidth = 2.2 * S; ctx.strokeText(g.banner, X, Y, LW * S - 16);
        ctx.fillStyle = invaded ? '#ff7d8c' : '#e8fbff';
        ctx.fillText(g.banner, X, Y, LW * S - 16);
    }
    ctx.globalAlpha = 1;
}

// ── UI bits ─────────────────────────────────────────────────────
function SpriteIcon({ rows, color, px = 3 }) {
    const w = rows[0].length, h = rows.length;
    return (
        <svg width={w * px} height={h * px} viewBox={`0 0 ${w} ${h}`} shapeRendering="crispEdges" style={{ filter: `drop-shadow(0 0 4px ${color})` }}>
            {rows.flatMap((row, y) => [...row].map((v, x) => (v === 'X' ? <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill={color} /> : null)))}
        </svg>
    );
}

const CTA = 'rounded-2xl font-display text-lg font-black text-white bg-gradient-to-b from-[#f0a6ff] to-[#9333ea] shadow-[0_4px_0_#5b1a8a] active:translate-y-[2px] active:shadow-[0_2px_0_#5b1a8a] flex items-center justify-center gap-1.5';

function Card({ children }) {
    return (
        <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="absolute inset-0 z-20 grid place-items-center bg-[#020409]/75 px-4"
        >
            <motion.div
                initial={{ scale: 0.85, y: 14 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 20 }}
                className="w-full max-w-[290px] text-center rounded-3xl px-5 py-6 border border-fuchsia-300/20 bg-[linear-gradient(180deg,rgba(34,18,58,.96),rgba(8,6,20,.96))] shadow-[0_20px_50px_rgba(0,0,0,.6),inset_0_1px_0_rgba(255,255,255,.12)]"
            >
                {children}
            </motion.div>
        </motion.div>
    );
}

// score counts up on the end card (writes text directly, no React re-render per frame)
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

function EndCard({ result, best, onHome, onAgain }) {
    const nextGoal = !result ? '' : !result.isBest && best > result.score
        ? `${(best - result.score).toLocaleString('en-IN')} pts to beat your best`
        : result.score === 0
            ? 'Clear Wave 1 & charge your first Nova'
            : `Reach Wave ${result.wave + 1} · ${(Math.ceil((result.score + 1) / 500) * 500).toLocaleString('en-IN')} pts`;
    return (
        <AnimatePresence>
            {result && (
                <motion.div key="end" className="fixed inset-0 z-[80] grid place-items-center px-6 bg-[#04030c]/75" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    <motion.div initial={{ scale: 0.8, y: 24 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 18 }}
                        className="w-full max-w-[320px] rounded-[26px] p-[2px] shadow-2xl" style={{ background: 'linear-gradient(180deg,#ff6ad5,#7c3aed 50%,#5ef2ff)' }}>
                        <div className="relative overflow-hidden rounded-[24px] px-5 py-6 text-center" style={{ background: 'linear-gradient(180deg,#2a1350,#0a0718)' }}>
                            <div className="pointer-events-none absolute -top-20 left-1/2 h-44 w-72 -translate-x-1/2 rounded-full" style={{ background: 'radial-gradient(closest-side, rgba(255,106,213,0.25), transparent)' }} />
                            {result.isBest ? (
                                <motion.div initial={{ scale: 0, rotate: -12 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 12, delay: 0.25 }}
                                    className="relative mx-auto inline-flex items-center gap-1.5 rounded-full bg-gradient-to-b from-yellow-200 to-amber-400 px-3 py-1 text-[11px] font-black tracking-[0.2em] text-amber-950 shadow-[0_4px_14px_rgba(251,191,36,0.45)]">
                                    <Crown size={13} /> NEW BEST
                                </motion.div>
                            ) : <div className="relative text-[11px] font-black tracking-[0.35em] text-fuchsia-200/70">GAME OVER</div>}
                            <div className="relative mt-2 font-display text-6xl font-black tabular-nums leading-none text-white" style={{ textShadow: '0 4px 0 rgba(0,0,0,.35), 0 0 24px rgba(255,106,213,.45)' }}><CountUp value={result.score} /></div>
                            <div className="relative mt-3 flex items-center justify-center gap-1.5 text-sm font-bold text-amber-200"><Crown size={16} className="fill-amber-300 text-amber-400" /> Best {best.toLocaleString('en-IN')}</div>
                            <div className="relative mt-4 grid grid-cols-3 gap-2">
                                {[['WAVE', result.wave], ['KILLS', result.kills], ['NOVAS', result.novas]].map(([k, v]) => (
                                    <div key={k} className="rounded-xl bg-black/30 border border-white/10 py-1.5">
                                        <div className="text-[10px] font-black tracking-[0.18em] text-white/50">{k}</div>
                                        <div className="font-mono text-base font-black text-cyan-200">{v}</div>
                                    </div>
                                ))}
                            </div>
                            <div className="relative mt-3 inline-flex items-center justify-center gap-1.5 rounded-xl bg-white/8 border border-cyan-300/20 px-3 py-1.5 text-[12px] font-bold text-cyan-100">
                                <Target size={13} className="shrink-0 text-cyan-300" />
                                <span>Next goal: {nextGoal}</span>
                            </div>
                            <div className="relative mt-4 flex gap-2">
                                <button onClick={onHome} className="flex-1 min-h-[48px] rounded-2xl font-black bg-white/10 border border-white/15 flex items-center justify-center gap-1.5"><House size={17} /> Home</button>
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
        ['Drag anywhere to steer', 'auto-fire is on (switch to hold-to-fire any time)'],
        ['Stop the formation', 'hide behind bunkers · 3 lives · bonus saucer for big points'],
        ['Nova', `every ${NOVA_KILLS} kills charge a Nova: tap it to wipe the lowest alien row`],
    ];
    return (
        <AnimatePresence>
            {open && (
                <motion.div key="howto" className="fixed inset-0 z-[85] grid place-items-center px-6 bg-[#04030c]/75" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    <motion.div initial={{ scale: 0.85, y: 20 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 20 }}
                        className="w-full max-w-[320px] rounded-[24px] p-[2px]" style={{ background: 'linear-gradient(160deg,#ff6ad5,#3a1a5e 50%,#5ef2ff)' }}>
                        <div className="rounded-[22px] px-5 py-5" style={{ background: 'linear-gradient(180deg,#2a1350,#0a0718)' }}>
                            <div className="text-[11px] font-black tracking-[0.35em] text-fuchsia-300/80 text-center">HOW TO PLAY</div>
                            <div className="mt-1 font-display text-2xl font-extrabold text-center">Star Defender</div>
                            <div className="mt-4 space-y-2.5">
                                {lines.map(([a, b], i) => (
                                    <div key={a} className="flex items-start gap-3">
                                        <span className="shrink-0 w-7 h-7 rounded-full grid place-items-center font-black text-sm text-[#1a0a2e]" style={{ background: i === 2 ? 'linear-gradient(180deg,#d8feff,#5ef2ff)' : 'linear-gradient(180deg,#ffc8f2,#ff6ad5)' }}>{i === 2 ? <Sparkles size={14} /> : i + 1}</span>
                                        <div className="min-w-0">
                                            <div className="font-bold text-[14px] leading-tight">{a}</div>
                                            <div className="text-[12px] text-white/60 leading-snug">{b}</div>
                                        </div>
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

const seenHowTo = () => { try { return localStorage.getItem(SEEN_KEY) === '1'; } catch { return true; } };

export default function StarDefender() {
    const navigate = useNavigate();
    const [phase, setPhase] = useState('menu'); // menu | playing | paused | over
    const [hud, setHud] = useState({ score: 0, lives: 3, wave: 1, nova: 0, spread: 0 });
    const [best, setBest] = useState(readBest);
    const [auto, setAuto] = useState(true);
    const [result, setResult] = useState(null);
    const [howto, setHowto] = useState(() => !seenHowTo());

    const wrapRef = useRef(null);
    const canvasRef = useRef(null);
    const G = useRef(null);
    const viewRef = useRef(null);
    const spritesRef = useRef(null);
    const phaseRef = useRef('menu');
    const autoRef = useRef(true);
    const dragRef = useRef(null);
    const heldRef = useRef(new Set());

    const clearInputs = useCallback(() => {
        heldRef.current.clear();
        dragRef.current = null;
        const g = G.current;
        if (g) {
            g.keys = 0;
            g.keyFire = false;
            g.firing = false;
        }
    }, []);

    const goPhase = useCallback((p) => {
        phaseRef.current = p;
        if (p !== 'playing') clearInputs();
        setPhase(p);
    }, [clearInputs]);

    // ── canvas sizing (crisp, DPR capped at 2) ──
    useEffect(() => {
        const wrap = wrapRef.current;
        const cv = canvasRef.current;
        const fit = () => {
            const w = wrap.clientWidth - 14;
            const h = wrap.clientHeight - 14;
            if (w < 50 || h < 50) return;
            const aspect = clamp(h / w, 1.35, 2.0);
            const cssW = Math.floor(Math.min(w, h / aspect, 460));
            const cssH = Math.floor(cssW * aspect);
            const dpr = Math.min(2, window.devicePixelRatio || 1);
            cv.style.width = `${cssW}px`;
            cv.style.height = `${cssH}px`;
            cv.width = Math.round(cssW * dpr);
            cv.height = Math.round(cssH * dpr);
            const S = cv.width / LW;
            const LH = (LW * cssH) / cssW;
            const prev = viewRef.current;
            viewRef.current = { cssW, cssH, dpr, S, LH };
            if (!prev || Math.abs(prev.S - S) > 0.01 || Math.abs(prev.LH - LH) > 0.5) spritesRef.current = buildSprites(S, dpr, LH);
            const g = G.current;
            if (!g) G.current = makeGame(LH, true);
            else if (Math.abs(g.LH - LH) > 0.5) {
                // keep the formation, move bottom-anchored things with the floor
                const d = LH - g.LH;
                g.LH = LH;
                for (const bk of g.bunkers) bk.y = Math.round(bk.y + d);
                g.ab = []; g.pb = [];
            }
        };
        fit();
        const ro = new ResizeObserver(fit);
        ro.observe(wrap);
        return () => ro.disconnect();
    }, []);

    // ── 60fps loop ──
    useEffect(() => {
        const ctx = canvasRef.current.getContext('2d');
        let raf = 0;
        let last = 0;
        let running = false;
        let shown = { score: -1, lives: -1, wave: -1, nova: -1, spread: -1 };

        const handle = (g, ev) => {
            for (const e of ev) {
                if (e === 'shoot') playSound('shoot', { haptic: false, shakeScreen: false });
                else if (e === 'kill') playSound('pop');
                else if (e === 'step') playSound('step', { haptic: false });
                else if (e === 'saucer') playSound('boost', { haptic: false });
                else if (e === 'bonus') playSound('coin');
                else if (e === 'powerup') playSound('ladder', { shakeScreen: false });
                else if (e === 'wave') playSound('combo', { shakeScreen: false });
                else if (e === 'life') playSound('clear');
                else if (e === 'novaReady') playSound('boost');
                else if (e === 'nova') { playSound('explode', { shakeScreen: false }); shake('soft'); }
                else if (e === 'novaHit') playSound('combo', { shakeScreen: false });
                else if (e === 'invaded') shake('hard');
                else if (e === 'die') { playSound('explode', { shakeScreen: false }); shake('medium'); }
                else if (e === 'over') {
                    const prev = readBest();
                    const isBest = g.score > prev;
                    if (isBest) { saveBest(g.score); setBest(g.score); }
                    setResult({ score: g.score, wave: g.wave, isBest, kills: g.kills, novas: g.novas });
                    goPhase('over');
                    reportGame(isBest ? 'best' : 'lose', { bonus: Math.min(90, (g.wave - 1) * 12 + Math.floor(g.kills / 4)) });
                    playSound('lose');
                }
            }
        };

        const frame = (t) => {
            raf = requestAnimationFrame(frame);
            const dt = last ? Math.min(0.05, (t - last) / 1000) : 0;
            last = t;
            const g = G.current;
            const view = viewRef.current;
            const sprites = spritesRef.current;
            if (!g || !view || !sprites) return;
            const ph = phaseRef.current;
            if (ph === 'playing' || (ph === 'menu' && g.demo)) {
                g.auto = autoRef.current;
                const ev = [];
                if (g.state !== 'over') {
                    if (g.hitstop > 0) g.hitstop = Math.max(0, g.hitstop - dt);
                    else update(g, dt, ev);
                }
                if (ev.length && !g.demo) handle(g, ev);
                const sp = Math.ceil(g.spreadT);
                if (!g.demo && (g.score !== shown.score || g.lives !== shown.lives || g.wave !== shown.wave || g.nova !== shown.nova || sp !== shown.spread)) {
                    shown = { score: g.score, lives: g.lives, wave: g.wave, nova: g.nova, spread: sp };
                    setHud(shown);
                }
            }
            draw(ctx, G.current, view, sprites, t / 1000);
        };
        const start = () => { if (running) return; running = true; last = 0; raf = requestAnimationFrame(frame); };
        const stop = () => { running = false; cancelAnimationFrame(raf); };
        const onVis = () => {
            if (document.hidden) {
                stop();
                clearInputs();
                if (phaseRef.current === 'playing') goPhase('paused');
            } else start();
        };
        const onBlur = () => {
            clearInputs();
            if (phaseRef.current === 'playing') goPhase('paused');
        };
        const keyDir = { ArrowLeft: -1, ArrowRight: 1, a: -1, d: 1, A: -1, D: 1 };
        const onKey = (e) => {
            const g = G.current;
            if (e.type === 'keydown' && (e.key === 'Escape' || e.key === 'p' || e.key === 'P')) {
                if (phaseRef.current === 'playing') goPhase('paused');
                else if (phaseRef.current === 'paused') goPhase('playing');
                return;
            }
            if (e.type === 'keydown' && (e.key === 'n' || e.key === 'N' || e.key === 'x' || e.key === 'X')) {
                if (g && !g.demo && phaseRef.current === 'playing') g.novaReq = true;
                return;
            }
            if (e.key in keyDir) {
                if (e.type === 'keydown') {
                    if (phaseRef.current === 'playing') heldRef.current.add(e.key);
                } else {
                    heldRef.current.delete(e.key);
                }
                let k = 0;
                heldRef.current.forEach((key) => { k += keyDir[key]; });
                if (g && !g.demo) g.keys = phaseRef.current === 'playing' ? clamp(k, -1, 1) : 0;
                e.preventDefault();
            }
            if (e.key === ' ') {
                if (g && !g.demo) g.keyFire = e.type === 'keydown' && phaseRef.current === 'playing';
                e.preventDefault();
            }
        };
        document.addEventListener('visibilitychange', onVis);
        window.addEventListener('blur', onBlur);
        window.addEventListener('keydown', onKey);
        window.addEventListener('keyup', onKey);
        start();
        return () => {
            stop();
            document.removeEventListener('visibilitychange', onVis);
            window.removeEventListener('blur', onBlur);
            window.removeEventListener('keydown', onKey);
            window.removeEventListener('keyup', onKey);
        };
    }, [goPhase, clearInputs]);

    const startGame = () => {
        const view = viewRef.current;
        if (!view) return;
        clearInputs();
        G.current = makeGame(view.LH, false);
        setHud({ score: 0, lives: 3, wave: 1, nova: 0, spread: 0 });
        setResult(null);
        goPhase('playing');
        playSound('turn');
    };
    const toggleAuto = () => {
        const v = !autoRef.current;
        autoRef.current = v;
        setAuto(v);
    };
    const fireNova = (e) => {
        e.stopPropagation();
        const g = G.current;
        if (g && !g.demo && phaseRef.current === 'playing') g.novaReq = true;
    };
    const openHelp = () => { if (phaseRef.current === 'playing') goPhase('paused'); setHowto(true); };
    const playFromHelp = () => {
        try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* storage blocked */ }
        setHowto(false);
        if (phaseRef.current === 'paused') goPhase('playing');
        else if (phaseRef.current === 'menu') startGame();
    };

    // ── drag anywhere to steer (instant on pointerdown); in hold mode, touching also fires ──
    const onDown = (e) => {
        if (e.target.closest?.('button')) return;
        const g = G.current;
        if (phaseRef.current !== 'playing' || !g || g.demo) return;
        dragRef.current = { x: e.clientX, start: g.ship.target };
        g.firing = true;
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    };
    const onMove = (e) => {
        const d = dragRef.current;
        const g = G.current;
        const view = viewRef.current;
        if (!d || !g || !view) return;
        g.ship.target = clamp(d.start + ((e.clientX - d.x) / view.cssW) * LW * 1.3, 7, LW - 7);
    };
    const onUp = () => {
        dragRef.current = null;
        if (G.current) G.current.firing = false;
    };

    const novaReady = hud.nova >= NOVA_KILLS;

    return (
        <div className="fixed inset-0 flex flex-col text-white select-none overflow-hidden bg-[radial-gradient(ellipse_at_top,#3a1a5e_0%,#140c2e_50%,#04030c_100%)]">
            <style>{`
                .sd-scan{background:repeating-linear-gradient(0deg,rgba(0,0,0,.24) 0px,rgba(0,0,0,.24) 1px,transparent 1px,transparent 3px);}
                .sd-vig{background:radial-gradient(ellipse at center,transparent 55%,rgba(0,0,0,.6) 100%);}
                .sd-glass{background:linear-gradient(160deg,rgba(255,255,255,.08) 0%,transparent 30%);}
                .sd-title{text-shadow:0 0 18px rgba(255,106,213,.55),0 3px 0 #3d0f3a;}
                .sd-orb{position:absolute;border-radius:9999px;will-change:transform;pointer-events:none;}
                @keyframes sd-d1{from{transform:translate3d(-6vw,-3vh,0) scale(1)}to{transform:translate3d(8vw,5vh,0) scale(1.12)}}
                @keyframes sd-d2{from{transform:translate3d(6vw,4vh,0) scale(1.08)}to{transform:translate3d(-7vw,-5vh,0) scale(.95)}}
                .sd-orb1{width:90vmax;height:90vmax;left:-45vmax;top:-45vmax;background:radial-gradient(closest-side,rgba(255,106,213,.14),transparent);animation:sd-d1 18s ease-in-out infinite alternate;}
                .sd-orb2{width:85vmax;height:85vmax;right:-45vmax;bottom:-42vmax;background:radial-gradient(closest-side,rgba(94,242,255,.12),transparent);animation:sd-d2 22s ease-in-out infinite alternate;}
                @keyframes sd-ready{0%,100%{transform:scale(1)}50%{transform:scale(1.08)}}
                .sd-ready{animation:sd-ready .8s ease-in-out infinite;}
            `}</style>
            <div className="sd-orb sd-orb1" />
            <div className="sd-orb sd-orb2" />

            <header className="relative flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2">
                <button onClick={() => navigate('/')} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Back"><ArrowLeft size={20} /></button>
                <div className="flex-1 text-center">
                    <div className="font-display font-extrabold text-lg leading-tight tracking-wide">Star Defender</div>
                    <div className="text-[10px] font-bold tracking-[0.25em] text-fuchsia-200/70">RETRO CLASSIC</div>
                </div>
                <button onClick={openHelp} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="How to play"><HelpCircle size={20} /></button>
                <button
                    onClick={() => (phase === 'playing' ? goPhase('paused') : phase === 'paused' ? goPhase('playing') : null)}
                    disabled={phase !== 'playing' && phase !== 'paused'}
                    className="p-2.5 rounded-xl bg-white/10 border border-white/15 disabled:opacity-30"
                    aria-label={phase === 'paused' ? 'Resume' : 'Pause'}
                >
                    {phase === 'paused' ? <Play size={20} /> : <Pause size={20} />}
                </button>
            </header>

            {/* HUD */}
            <div className="relative px-3 pb-2">
                <div className="mx-auto max-w-[460px] flex items-center gap-3 rounded-2xl bg-black/40 border border-white/10 px-3 py-2 shadow-[inset_0_1px_0_rgba(255,255,255,.08)]">
                    <div className="min-w-0">
                        <div className="text-[10px] font-black tracking-[0.25em] text-fuchsia-200/70">SCORE</div>
                        <motion.div key={hud.score} initial={{ scale: 1.15 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 18 }}
                            className="origin-left font-mono text-2xl font-black leading-none tabular-nums text-white" style={{ textShadow: '0 0 12px rgba(255,106,213,.6)' }}>{String(hud.score).padStart(5, '0')}</motion.div>
                    </div>
                    <div className="min-w-0">
                        <div className="text-[10px] font-black tracking-[0.25em] text-amber-200/70 flex items-center gap-0.5"><Crown size={9} />HI</div>
                        <div className="font-mono text-base font-black leading-none tabular-nums text-amber-200 mt-1">{String(Math.max(best, hud.score)).padStart(5, '0')}</div>
                    </div>
                    <div className="min-w-0">
                        <div className="text-[10px] font-black tracking-[0.25em] text-cyan-200/70">WAVE</div>
                        <div className="font-mono text-base font-black leading-none tabular-nums text-cyan-200 mt-1">{hud.wave}</div>
                    </div>
                    <div className="ml-auto flex items-center gap-1" aria-label={`${hud.lives} lives`}>
                        {Array.from({ length: Math.max(0, hud.lives) }).map((_, i) => <SpriteIcon key={i} rows={SHIP} color={SHIP_C} px={1.5} />)}
                    </div>
                    <button
                        onClick={toggleAuto}
                        className={`min-h-[36px] flex items-center gap-1 text-[10px] font-black px-2 py-1.5 rounded-lg border ${auto ? 'bg-amber-300/15 border-amber-300/40 text-amber-200' : 'bg-white/10 border-white/15 text-white/80'}`}
                        aria-label="Fire mode"
                    >
                        {auto ? <Zap size={12} /> : <Hand size={12} />}{auto ? 'AUTO' : 'HOLD'}
                    </button>
                </div>
            </div>

            <main
                className="relative flex-1 min-h-0 flex flex-col items-center px-3 pb-[max(env(safe-area-inset-bottom),10px)] touch-none"
                onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
            >
                <div ref={wrapRef} className="flex-1 min-h-0 w-full flex items-center justify-center">
                    <div className="relative rounded-[22px] p-[6px]" style={{ background: 'linear-gradient(160deg,#5a3d78 0%,#21163a 40%,#0d0a1a 100%)', boxShadow: '0 18px 40px rgba(0,0,0,.55), inset 0 1px 0 rgba(255,255,255,.2), inset 0 -2px 0 rgba(0,0,0,.4)' }}>
                        <div className="relative rounded-[16px] overflow-hidden" style={{ boxShadow: '0 0 0 1px #000, 0 0 26px rgba(255,106,213,.14)' }}>
                            <canvas ref={canvasRef} className="block" />
                            <div className="sd-scan absolute inset-0 pointer-events-none opacity-60" />
                            <div className="sd-vig absolute inset-0 pointer-events-none" />
                            <div className="sd-glass absolute inset-0 pointer-events-none" />

                            <AnimatePresence>
                                {phase === 'menu' && (
                                    <Card key="menu">
                                        <div className="text-[10px] font-black tracking-[0.35em] text-fuchsia-300/80">RETRO CLASSIC</div>
                                        <div className="sd-title mt-1 font-mono text-[32px] leading-[1.05] font-black text-fuchsia-50">STAR<br />DEFENDER</div>
                                        <div className="mt-3 inline-flex items-center gap-1.5 text-xs font-bold text-amber-200 bg-black/40 border border-white/10 px-3 py-1 rounded-full">
                                            <Crown size={13} /> Best {best.toLocaleString('en-IN')}
                                        </div>
                                        <div className="mt-4 grid grid-cols-4 gap-1 rounded-2xl bg-black/40 border border-white/10 px-2 py-2.5 items-end">
                                            {[['a', '30'], ['b', '20'], ['c', '10']].map(([k, pts]) => (
                                                <div key={k} className="flex flex-col items-center gap-1">
                                                    <SpriteIcon rows={KINDS[k].rows[0]} color={KINDS[k].color} px={2.4} />
                                                    <span className="font-mono text-[11px] font-black" style={{ color: KINDS[k].color }}>{pts}</span>
                                                </div>
                                            ))}
                                            <div className="flex flex-col items-center gap-1">
                                                <SpriteIcon rows={SAUCER} color={SAUCER_C} px={2} />
                                                <span className="font-mono text-[11px] font-black" style={{ color: SAUCER_C }}>???</span>
                                            </div>
                                        </div>
                                        <div className="mt-3 grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-black/40 border border-white/10">
                                            {[[true, 'Auto-fire'], [false, 'Hold to fire']].map(([v, label]) => (
                                                <button key={label} onClick={() => { autoRef.current = v; setAuto(v); }}
                                                    className={`min-h-[40px] py-2 rounded-xl text-xs font-black ${auto === v ? 'bg-amber-300 text-slate-900 shadow-[0_0_14px_rgba(252,211,77,.5)]' : 'text-white/70'}`}>
                                                    {label}
                                                </button>
                                            ))}
                                        </div>
                                        <button onClick={startGame} className={`w-full mt-4 min-h-[48px] ${CTA}`}>
                                            <Play size={18} fill="currentColor" /> Play
                                        </button>
                                        <div className="mt-3 text-[11px] text-white/55">Drag to move · {NOVA_KILLS} kills charge a Nova</div>
                                    </Card>
                                )}
                                {phase === 'paused' && (
                                    <Card key="pause">
                                        <div className="sd-title font-mono text-2xl font-black text-fuchsia-50">PAUSED</div>
                                        <div className="mt-1 text-sm text-white/60">Score {hud.score.toLocaleString('en-IN')} · Wave {hud.wave}</div>
                                        <button onClick={() => goPhase('playing')} className={`w-full mt-4 min-h-[48px] ${CTA}`}><Play size={18} fill="currentColor" /> Resume</button>
                                        <div className="mt-2 grid grid-cols-2 gap-2">
                                            <button onClick={startGame} className="min-h-[44px] flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-white/10 border border-white/15 text-sm font-bold"><RotateCcw size={15} /> Restart</button>
                                            <button onClick={() => navigate('/')} className="min-h-[44px] flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-white/10 border border-white/15 text-sm font-bold"><House size={15} /> Home</button>
                                        </div>
                                    </Card>
                                )}
                            </AnimatePresence>
                        </div>
                    </div>
                </div>

                {/* dedicated bottom dock strip: Nova charge + trigger + active power-up */}
                <div className="shrink-0 w-full max-w-[460px] pt-2">
                    <div className="flex items-center gap-2.5 rounded-2xl bg-black/40 border border-white/10 px-3 py-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,.06)]">
                        <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between text-[10px] font-black tracking-[0.2em] mb-1">
                                <span className={novaReady ? 'text-cyan-200' : 'text-cyan-200/65'}>
                                    {hud.spread > 0
                                        ? <span className="inline-flex items-center gap-1 text-amber-200"><Zap size={10} /> TRIPLE {hud.spread}s</span>
                                        : novaReady ? 'NOVA READY' : 'NOVA CHARGE'}
                                </span>
                                <span className="font-mono text-white/70 tabular-nums">{Math.min(hud.nova, NOVA_KILLS)}/{NOVA_KILLS}</span>
                            </div>
                            <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                                <div className="h-full rounded-full transition-[width] duration-150"
                                    style={{
                                        width: `${Math.min(100, Math.round((hud.nova / NOVA_KILLS) * 100))}%`,
                                        background: novaReady ? 'linear-gradient(90deg,#e9feff,#5ef2ff)' : 'linear-gradient(90deg,#9333ea,#5ef2ff)',
                                        boxShadow: novaReady ? '0 0 10px rgba(94,242,255,.8)' : 'none',
                                    }} />
                            </div>
                        </div>
                        <button
                            data-fx="off"
                            onPointerDown={fireNova}
                            disabled={phase !== 'playing' || !novaReady}
                            aria-label="Fire nova"
                            className={`shrink-0 min-h-[44px] px-4 rounded-xl border font-display font-black text-xs tracking-wider flex items-center gap-1.5 transition-all ${novaReady && phase === 'playing'
                                ? 'sd-ready border-cyan-200 text-[#04232b] shadow-[0_0_18px_rgba(94,242,255,.65)]'
                                : 'border-white/10 bg-white/5 text-white/40 opacity-65'}`}
                            style={novaReady && phase === 'playing' ? { background: 'linear-gradient(180deg,#e9feff,#5ef2ff)' } : undefined}
                        >
                            <Sparkles size={16} />
                            <span>NOVA</span>
                        </button>
                    </div>
                </div>
            </main>

            <EndCard result={phase === 'over' && !howto ? result : null} best={Math.max(best, result?.score || 0)}
                onHome={() => navigate('/')} onAgain={startGame} />
            <HowTo open={howto} onPlay={playFromHelp} />
        </div>
    );
}
