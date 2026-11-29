import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Pause, Play, RotateCcw, House, Trophy, Zap, Hand } from 'lucide-react';
import { playSound, shake } from '../utils/audio';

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

function makeBunkers(LH) {
    const out = [];
    const gap = (LW - 28 - BW) / 3;
    for (let i = 0; i < 4; i++) {
        const cells = new Uint8Array(BW * BH);
        for (let y = 0; y < BH; y++) {
            for (let x = 0; x < BW; x++) {
                let on = true;
                if (y < 3 && (x < 3 - y || x > BW - 1 - (3 - y))) on = false;
                if (y >= 8 && x >= 5 && x <= 12) on = false;
                if (y === 7 && x >= 6 && x <= 11) on = false;
                cells[y * BW + x] = on ? 1 : 0;
            }
        }
        out.push({ x: Math.round(14 + i * gap), y: Math.round(LH - 46), cells });
    }
    return out;
}

function makeStars(LH) {
    const s = [];
    for (let i = 0; i < 46; i++) s.push({ x: Math.random() * LW, y: Math.random() * LH, ph: Math.random() * 6.3, sp: 0.6 + Math.random() * 1.6, big: Math.random() < 0.15 });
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
        pb: [], ab: [], parts: [], pops: [], bunkers: [], stars: makeStars(LH),
        saucer: null, saucerT: demo ? 4 : 14 + Math.random() * 8,
        ship: { x: LW / 2, target: LW / 2 }, fireCd: 0.5, fireT: 1.6, dead: 0, inv: 0,
        state: 'play', waveT: 0, nextLife: 1500, firing: false, keyFire: false, keys: 0, auto: true, banner: '', bannerT: 0,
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
        q.vx *= 0.96; q.vy = q.vy * 0.96 + 14 * dt;
        q.life -= dt;
        if (q.life <= 0) g.parts.splice(i, 1);
    }
    for (let i = g.pops.length - 1; i >= 0; i--) { g.pops[i].t -= dt; g.pops[i].y -= 10 * dt; if (g.pops[i].t <= 0) g.pops.splice(i, 1); }
    if (g.bannerT > 0) g.bannerT -= dt;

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
        g.fireCd -= dt;
        const wantFire = g.auto || g.firing || g.keyFire;
        if (wantFire && g.fireCd <= 0 && g.dead <= 0 && g.state === 'play' && g.pb.length < 2) {
            g.pb.push({ x: g.ship.x - 0.5, y: sy - 4 });
            g.fireCd = 0.4;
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
                    for (let y = Math.max(0, Math.floor(ay - bk.y)); y < Math.min(BH, Math.ceil(ay + 8 - bk.y)); y++)
                        for (let x = Math.max(0, Math.floor(ax - bk.x)); x < Math.min(BW, Math.ceil(ax + w - bk.x)); x++) bk.cells[y * BW + x] = 0;
                }
            }
            if (maxY >= sy) {
                if (g.demo) { setupWave(g); }
                else if (g.dead <= 0) {
                    g.lives = 1;
                    g.inv = 0;
                    killPlayer(g, ev);
                    g.lives = 0;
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
                    shatter(g, K.rows[g.frame], ax, ay, K.color, 38);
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
        if (hit || b.y < -6) g.pb.splice(i, 1);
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
function buildSprites(S, dpr) {
    const glow = 5 * dpr;
    const sp = {};
    for (const k of Object.keys(KINDS)) sp[k] = KINDS[k].rows.map((r) => makeSprite(r, KINDS[k].color, S, glow));
    sp.ship = makeSprite(SHIP, SHIP_C, S, glow);
    sp.saucer = makeSprite(SAUCER, SAUCER_C, S, glow * 1.4);
    return sp;
}

function draw(ctx, g, view, sprites, time) {
    const { S, dpr } = view;
    const LH = g.LH;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#02040a';
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    const R = (x, y, w, h) => {
        const x0 = Math.round(x * S), y0 = Math.round(y * S);
        ctx.fillRect(x0, y0, Math.max(1, Math.round((x + w) * S) - x0), Math.max(1, Math.round((y + h) * S) - y0));
    };
    const spr = (s, x, y) => ctx.drawImage(s.cv, Math.round(x * S) - s.pad, Math.round(y * S) - s.pad);

    // stars
    for (const st of g.stars) {
        ctx.globalAlpha = 0.18 + 0.3 * (0.5 + 0.5 * Math.sin(time * st.sp + st.ph));
        ctx.fillStyle = st.big ? '#bfe3ff' : '#8fa8d8';
        R(st.x, st.y, st.big ? 1 : 0.5, st.big ? 1 : 0.5);
    }
    ctx.globalAlpha = 1;

    // ground line
    ctx.fillStyle = 'rgba(93,255,143,0.55)';
    R(2, LH - 5, LW - 4, 0.6);

    // bunkers (row runs keep draw calls low)
    ctx.fillStyle = BUNKER_C;
    ctx.shadowColor = BUNKER_C;
    ctx.shadowBlur = 4 * dpr;
    for (const bk of g.bunkers) {
        for (let y = 0; y < BH; y++) {
            let x = 0;
            while (x < BW) {
                if (!bk.cells[y * BW + x]) { x++; continue; }
                const start = x;
                while (x < BW && bk.cells[y * BW + x]) x++;
                R(bk.x + start, bk.y + y, x - start, 1);
            }
        }
    }
    ctx.shadowBlur = 0;

    // aliens
    for (const a of g.aliens) if (a.alive) spr(sprites[a.k][g.frame], alienX(g, a), alienY(g, a));
    if (g.saucer) spr(sprites.saucer, g.saucer.x, g.saucer.y);

    // bullets
    ctx.shadowBlur = 6 * dpr;
    ctx.shadowColor = '#ffffff';
    ctx.fillStyle = '#ffffff';
    for (const b of g.pb) R(b.x, b.y, 1, 4);
    for (const q of g.ab) {
        const col = q.kind ? '#ffd27a' : '#ff9df0';
        ctx.shadowColor = col;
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
    ctx.shadowBlur = 0;

    // player
    if (!g.demo && g.dead <= 0 && !(g.inv > 0 && Math.floor(time * 12) % 2)) spr(sprites.ship, g.ship.x - 6.5, shipY(g));

    // pixel debris
    ctx.globalCompositeOperation = 'lighter';
    for (const q of g.parts) {
        ctx.globalAlpha = Math.max(0, q.life / q.max);
        ctx.fillStyle = q.color;
        R(q.x, q.y, 1, 1);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    // text: popups + banner
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const p of g.pops) {
        ctx.globalAlpha = Math.min(1, p.t * 2);
        ctx.font = `900 ${Math.round(6 * S)}px ui-monospace, Menlo, Consolas, monospace`;
        ctx.shadowBlur = 8 * dpr;
        ctx.shadowColor = p.color;
        ctx.fillStyle = p.color;
        ctx.fillText(p.text, p.x * S, p.y * S);
    }
    if (!g.demo && g.bannerT > 0 && g.banner) {
        ctx.globalAlpha = Math.min(1, g.bannerT * 3);
        ctx.font = `900 ${Math.round(12 * S)}px ui-monospace, Menlo, Consolas, monospace`;
        ctx.shadowBlur = 16 * dpr;
        ctx.shadowColor = '#5ef2ff';
        ctx.fillStyle = '#e8fbff';
        ctx.fillText(g.banner, (LW / 2) * S, (LH * 0.55) * S);
    }
    ctx.shadowBlur = 0;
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

function Card({ children }) {
    return (
        <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="absolute inset-0 z-20 grid place-items-center bg-[#020409]/70 backdrop-blur-[2px] px-4"
        >
            <motion.div
                initial={{ scale: 0.9, y: 12 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 320, damping: 24 }}
                className="w-full max-w-[290px] text-center rounded-3xl px-5 py-6 border border-fuchsia-300/20 bg-[linear-gradient(180deg,rgba(34,18,58,.95),rgba(8,6,20,.95))] shadow-[0_20px_50px_rgba(0,0,0,.6),inset_0_1px_0_rgba(255,255,255,.12)]"
            >
                {children}
            </motion.div>
        </motion.div>
    );
}

export default function StarDefender() {
    const navigate = useNavigate();
    const [phase, setPhase] = useState('menu'); // menu | playing | paused | over
    const [hud, setHud] = useState({ score: 0, lives: 3, wave: 1 });
    const [best, setBest] = useState(readBest);
    const [auto, setAuto] = useState(true);
    const [result, setResult] = useState(null);

    const wrapRef = useRef(null);
    const canvasRef = useRef(null);
    const G = useRef(null);
    const viewRef = useRef(null);
    const spritesRef = useRef(null);
    const phaseRef = useRef('menu');
    const autoRef = useRef(true);
    const dragRef = useRef(null);

    const goPhase = useCallback((p) => { phaseRef.current = p; setPhase(p); }, []);

    // ── canvas sizing (crisp with devicePixelRatio) ──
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
            const dpr = Math.min(3, window.devicePixelRatio || 1);
            cv.style.width = `${cssW}px`;
            cv.style.height = `${cssH}px`;
            cv.width = Math.round(cssW * dpr);
            cv.height = Math.round(cssH * dpr);
            const S = cv.width / LW;
            const LH = (LW * cssH) / cssW;
            const prev = viewRef.current;
            viewRef.current = { cssW, cssH, dpr, S, LH };
            if (!prev || Math.abs(prev.S - S) > 0.01) spritesRef.current = buildSprites(S, dpr);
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
        let shown = { score: -1, lives: -1, wave: -1 };

        const handle = (g, ev) => {
            for (const e of ev) {
                if (e === 'shoot') playSound('shoot', { haptic: false, shakeScreen: false });
                else if (e === 'kill') playSound('pop');
                else if (e === 'step') playSound('step', { haptic: false });
                else if (e === 'saucer') playSound('boost', { haptic: false });
                else if (e === 'bonus') playSound('coin');
                else if (e === 'wave') playSound('combo', { shakeScreen: false });
                else if (e === 'life') playSound('clear');
                else if (e === 'die') { playSound('explode', { shakeScreen: false }); shake('medium'); }
                else if (e === 'over') {
                    const prev = readBest();
                    const isBest = g.score > prev;
                    if (isBest) { saveBest(g.score); setBest(g.score); }
                    setResult({ score: g.score, wave: g.wave, isBest });
                    goPhase('over');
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
                if (g.state !== 'over') update(g, dt, ev);
                if (ev.length && !g.demo) handle(g, ev);
                if (!g.demo && (g.score !== shown.score || g.lives !== shown.lives || g.wave !== shown.wave)) {
                    shown = { score: g.score, lives: g.lives, wave: g.wave };
                    setHud(shown);
                }
            }
            draw(ctx, G.current, view, sprites, t / 1000);
        };
        const start = () => { if (running) return; running = true; last = 0; raf = requestAnimationFrame(frame); };
        const stop = () => { running = false; cancelAnimationFrame(raf); };
        const onVis = () => {
            if (document.hidden) { stop(); if (phaseRef.current === 'playing') goPhase('paused'); } else start();
        };
        const keyDir = { ArrowLeft: -1, ArrowRight: 1, a: -1, d: 1, A: -1, D: 1 };
        const held = new Set();
        const onKey = (e) => {
            const g = G.current;
            if (e.type === 'keydown' && (e.key === 'Escape' || e.key === 'p' || e.key === 'P')) {
                if (phaseRef.current === 'playing') goPhase('paused');
                else if (phaseRef.current === 'paused') goPhase('playing');
                return;
            }
            if (e.key in keyDir) {
                if (e.type === 'keydown') held.add(e.key); else held.delete(e.key);
                let k = 0;
                held.forEach((key) => { k += keyDir[key]; });
                if (g && !g.demo) g.keys = clamp(k, -1, 1);
                e.preventDefault();
            }
            if (e.key === ' ') {
                if (g && !g.demo) g.keyFire = e.type === 'keydown';
                e.preventDefault();
            }
        };
        document.addEventListener('visibilitychange', onVis);
        window.addEventListener('keydown', onKey);
        window.addEventListener('keyup', onKey);
        start();
        return () => {
            stop();
            document.removeEventListener('visibilitychange', onVis);
            window.removeEventListener('keydown', onKey);
            window.removeEventListener('keyup', onKey);
        };
    }, [goPhase]);

    const startGame = () => {
        const view = viewRef.current;
        if (!view) return;
        G.current = makeGame(view.LH, false);
        setHud({ score: 0, lives: 3, wave: 1 });
        setResult(null);
        goPhase('playing');
        playSound('turn');
    };
    const toggleAuto = () => {
        const v = !autoRef.current;
        autoRef.current = v;
        setAuto(v);
    };

    // ── drag anywhere to steer; in hold mode, touching also fires ──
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

    return (
        <div className="fixed inset-0 flex flex-col text-white select-none overflow-hidden bg-[radial-gradient(ellipse_at_top,#3a1a5e_0%,#140c2e_50%,#04030c_100%)]">
            <style>{`
                .sd-scan{background:repeating-linear-gradient(0deg,rgba(0,0,0,.24) 0px,rgba(0,0,0,.24) 1px,transparent 1px,transparent 3px);}
                .sd-vig{background:radial-gradient(ellipse at center,transparent 55%,rgba(0,0,0,.6) 100%);}
                .sd-glass{background:linear-gradient(160deg,rgba(255,255,255,.08) 0%,transparent 30%);}
                .sd-title{text-shadow:0 0 18px rgba(255,106,213,.55),0 3px 0 #3d0f3a;}
            `}</style>

            <header className="flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2">
                <button onClick={() => navigate('/')} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Back"><ArrowLeft size={20} /></button>
                <div className="flex-1 text-center">
                    <div className="font-display font-extrabold text-lg leading-tight tracking-wide">Star Defender</div>
                    <div className="text-[10px] font-bold tracking-[0.25em] text-fuchsia-200/70">RETRO CLASSIC</div>
                </div>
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
            <div className="px-3 pb-2">
                <div className="mx-auto max-w-[460px] flex items-center gap-3 rounded-2xl bg-black/40 border border-white/10 px-3 py-2 shadow-[inset_0_1px_0_rgba(255,255,255,.08)]">
                    <div className="min-w-0">
                        <div className="text-[9px] font-black tracking-[0.3em] text-fuchsia-200/70">SCORE</div>
                        <div className="font-mono text-2xl font-black leading-none tabular-nums text-white" style={{ textShadow: '0 0 12px rgba(255,106,213,.6)' }}>{String(hud.score).padStart(5, '0')}</div>
                    </div>
                    <div className="min-w-0">
                        <div className="text-[9px] font-black tracking-[0.3em] text-amber-200/70">HI</div>
                        <div className="font-mono text-base font-black leading-none tabular-nums text-amber-200 mt-1">{String(Math.max(best, hud.score)).padStart(5, '0')}</div>
                    </div>
                    <div className="min-w-0">
                        <div className="text-[9px] font-black tracking-[0.3em] text-cyan-200/70">WAVE</div>
                        <div className="font-mono text-base font-black leading-none tabular-nums text-cyan-200 mt-1">{hud.wave}</div>
                    </div>
                    <div className="ml-auto flex items-center gap-1" aria-label={`${hud.lives} lives`}>
                        {Array.from({ length: Math.max(0, hud.lives) }).map((_, i) => <SpriteIcon key={i} rows={SHIP} color={SHIP_C} px={1.5} />)}
                    </div>
                    <button
                        onClick={toggleAuto}
                        className={`flex items-center gap-1 text-[10px] font-black px-2 py-1.5 rounded-lg border ${auto ? 'bg-amber-300/15 border-amber-300/40 text-amber-200' : 'bg-white/10 border-white/15 text-white/80'}`}
                        aria-label="Fire mode"
                    >
                        {auto ? <Zap size={12} /> : <Hand size={12} />}{auto ? 'AUTO' : 'HOLD'}
                    </button>
                </div>
            </div>

            <main
                className="relative flex-1 min-h-0 px-3 pb-[max(env(safe-area-inset-bottom),10px)] touch-none"
                onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
            >
                <div ref={wrapRef} className="w-full h-full flex items-center justify-center">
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
                                            <Trophy size={13} /> Best {best.toLocaleString('en-IN')}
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
                                                    className={`py-2 rounded-xl text-xs font-black ${auto === v ? 'bg-amber-300 text-slate-900 shadow-[0_0_14px_rgba(252,211,77,.5)]' : 'text-white/70'}`}>
                                                    {label}
                                                </button>
                                            ))}
                                        </div>
                                        <button onClick={startGame} className="btn-primary w-full mt-4" style={{ background: 'linear-gradient(135deg,#e879f9,#9333ea)' }}>
                                            <Play size={18} /> Play
                                        </button>
                                        <div className="mt-3 text-[11px] text-white/55">Drag anywhere to move · 3 lives</div>
                                    </Card>
                                )}
                                {phase === 'paused' && (
                                    <Card key="pause">
                                        <div className="sd-title font-mono text-2xl font-black text-fuchsia-50">PAUSED</div>
                                        <div className="mt-1 text-sm text-white/60">Score {hud.score.toLocaleString('en-IN')} · Wave {hud.wave}</div>
                                        <button onClick={() => goPhase('playing')} className="btn-primary w-full mt-4" style={{ background: 'linear-gradient(135deg,#e879f9,#9333ea)' }}><Play size={18} /> Resume</button>
                                        <div className="mt-2 grid grid-cols-2 gap-2">
                                            <button onClick={startGame} className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-white/10 border border-white/15 text-sm font-bold"><RotateCcw size={15} /> Restart</button>
                                            <button onClick={() => navigate('/')} className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-white/10 border border-white/15 text-sm font-bold"><House size={15} /> Home</button>
                                        </div>
                                    </Card>
                                )}
                                {phase === 'over' && result && (
                                    <Card key="over">
                                        <div className="text-[10px] font-black tracking-[0.35em] text-fuchsia-300/80">REACHED WAVE {result.wave}</div>
                                        <div className="sd-title mt-1 font-mono text-3xl font-black text-fuchsia-50">GAME OVER</div>
                                        <div className="mt-3 font-mono text-4xl font-black tabular-nums text-white" style={{ textShadow: '0 0 16px rgba(255,106,213,.6)' }}>{result.score.toLocaleString('en-IN')}</div>
                                        {result.isBest
                                            ? <div className="mt-2 inline-flex items-center gap-1.5 text-xs font-black text-slate-900 bg-amber-300 px-3 py-1 rounded-full"><Trophy size={13} /> New best!</div>
                                            : <div className="mt-2 text-sm text-white/60">Best {best.toLocaleString('en-IN')}</div>}
                                        <button onClick={startGame} className="btn-primary w-full mt-4" style={{ background: 'linear-gradient(135deg,#e879f9,#9333ea)' }}><RotateCcw size={18} /> Play again</button>
                                        <button onClick={() => navigate('/')} className="mt-2 w-full flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-white/10 border border-white/15 text-sm font-bold"><House size={15} /> Home</button>
                                    </Card>
                                )}
                            </AnimatePresence>
                        </div>
                    </div>
                </div>
            </main>
        </div>
    );
}
