import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

// Hooks + pure helpers shared by both rummy tables (components live in common.jsx).

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const nextFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ── landscape stage context ─────────────────────────────────────
// The table always renders in landscape. On a portrait screen the whole stage is
// rotated 90° with CSS; toLocal() maps screen (client) coordinates into stage space.
export const StageCtx = createContext({ rotated: false, W: 800, H: 400, toLocal: (x, y) => ({ x, y }) });
export const useStage = () => useContext(StageCtx);

// visible viewport (clientWidth excludes a desktop scrollbar; phones have overlay bars)
const readVp = () => {
    const de = document.documentElement;
    return { w: de.clientWidth || window.innerWidth, h: window.innerHeight || de.clientHeight };
};
export function useViewport() {
    const [vp, setVp] = useState(readVp);
    useEffect(() => {
        const f = () => setVp((o) => { const n = readVp(); return n.w === o.w && n.h === o.h ? o : n; });
        window.addEventListener('resize', f);
        window.addEventListener('orientationchange', f);
        return () => { window.removeEventListener('resize', f); window.removeEventListener('orientationchange', f); };
    }, []);
    return vp;
}

export function useGeom() {
    const { toLocal } = useStage();
    return useMemo(() => ({
        rect: (el) => {
            if (!el) return null;
            const r = el.getBoundingClientRect();
            const a = toLocal(r.left, r.top), b = toLocal(r.right, r.bottom);
            const left = Math.min(a.x, b.x), top = Math.min(a.y, b.y), right = Math.max(a.x, b.x), bottom = Math.max(a.y, b.y);
            return { left, top, right, bottom, width: right - left, height: bottom - top };
        },
        center: (el) => {
            if (!el) return null;
            const r = el.getBoundingClientRect();
            return toLocal(r.left + r.width / 2, r.top + r.height / 2);
        },
        point: (x, y) => toLocal(x, y),
    }), [toLocal]);
}

export const inRect = (p, r, pad = 0) => !!(p && r && p.x > r.left - pad && p.x < r.right + pad && p.y > r.top - pad && p.y < r.bottom + pad);

export function useElSize(el) {
    const [s, setS] = useState({ w: 0, h: 0 });
    useEffect(() => {
        if (!el) return undefined;
        const ro = new ResizeObserver(([e]) => setS((o) => (o.w === e.contentRect.width && o.h === e.contentRect.height ? o : { w: e.contentRect.width, h: e.contentRect.height })));
        ro.observe(el);
        return () => ro.disconnect();
    }, [el]);
    return s;
}

// ── flights (cards flying between spots, in stage coordinates) ──
// Flights live in their own tiny store: adding/removing a flying card re-renders ONLY the
// flight layer, not the whole table (dealing 39 cards used to re-render the table ~80 times).
function createFlightStore() {
    let list = [];
    const subs = new Set();
    const emit = () => subs.forEach((f) => f());
    return {
        get: () => list,
        subscribe: (f) => { subs.add(f); return () => subs.delete(f); },
        add: (x) => { list = [...list, x]; emit(); },
        remove: (id) => { list = list.filter((x) => x.id !== id); emit(); },
        clear: () => { list = []; emit(); },
    };
}
export function useFlights() {
    const [store] = useState(createFlightStore);
    const fid = useRef(0);
    const fly = useCallback((from, to, card, faceUp, dur = 0.36, w = 46) => new Promise((res) => {
        if (!from || !to) { res(); return; }
        const id = ++fid.current;
        let done = false;
        const finish = () => {
            if (done) return;
            done = true;
            store.remove(id);
            res();
        };
        store.add({ id, from, to, card, faceUp, dur, w, finish, spin: (Math.random() - 0.5) * 24 });
        setTimeout(finish, dur * 1000 + 300);
    }), [store]);
    return { flights: store, fly, clearFlights: store.clear };
}

// ── particles + floating text (CSS keyframes only, transform/opacity) ──
const GOLD = ['#fde68a', '#facc15', '#f59e0b', '#fff7d6'];
export function useFx() {
    // same idea as flights: effects have their own store so a sparkle never re-renders the table
    const [fx] = useState(createFlightStore);
    const idr = useRef(0);
    const add = useCallback((item, ms) => {
        const id = ++idr.current;
        fx.add({ ...item, id });
        setTimeout(() => fx.remove(id), ms);
    }, [fx]);
    const burst = useCallback((pt, { n = 14, colors = GOLD, spread = 64 } = {}) => {
        if (!pt) return;
        const parts = Array.from({ length: n }, (_, i) => {
            const a = (i / n) * Math.PI * 2 + Math.random() * 0.5;
            const d = spread * (0.5 + Math.random() * 0.6);
            return { dx: Math.cos(a) * d, dy: Math.sin(a) * d - 12, s: 4 + Math.random() * 5, c: colors[i % colors.length], delay: Math.random() * 70, star: i % 4 === 0 };
        });
        add({ type: 'burst', x: pt.x, y: pt.y, parts }, 1000);
    }, [add]);
    const pop = useCallback((pt, text, color = '#fde047', big = false) => {
        if (!pt) return;
        add({ type: 'pop', x: pt.x, y: pt.y, text, color, big }, 1300);
    }, [add]);
    const clearFx = fx.clear;
    return { fx, burst, pop, clearFx };
}

// ── hand layout ─────────────────────────────────────────────────
export const FRAME = 7; // px of frame around a meld
export function handLayout(groups, W, cw) {
    const n = groups.reduce((t, g) => t + g.length, 0);
    const ch = Math.round(cw * 1.4);
    const ng = groups.length;
    let gap, step;
    // framed layout: groups sit apart so a border can wrap each whole meld
    // (gap = what the last card sticks out past the step + room for two frame edges)
    if (n > ng && ng > 1) {
        const fs = Math.min((W - cw - (cw + FRAME * 2) * (ng - 1)) / (n - ng), cw * 0.66);
        if (fs >= cw * 0.3) { step = fs; gap = cw - fs + FRAME * 2; }
    }
    if (step === undefined) {
        gap = Math.round(cw * 0.2);
        step = n > 1 ? (W - cw - gap * (ng - 1)) / (n - 1) : 0;
        if (n > 1 && step < cw * 0.3) { gap = 5; step = (W - cw - gap * (ng - 1)) / (n - 1); }
        step = Math.min(step, cw * 0.66);
    }
    const total = cw + step * Math.max(0, n - 1) + gap * Math.max(0, ng - 1);
    let x = (W - total) / 2;
    const items = {};
    const spans = [];
    let order = 0;
    groups.forEach((gr, gi) => {
        const x0 = x;
        gr.forEach((id, k) => { items[id] = { x, gi, k, order: order++ }; x += step; });
        const lastX = x - step;
        spans.push({ x0, x1: gi === ng - 1 ? lastX + cw : lastX + step + gap * 0.5, lastX, right: lastX + cw });
        x += gap;
    });
    return { items, spans, cw, ch, step, gap };
}

// new groups after dropping card `id` at stage-x `cx` (relative to the hand box)
export function reorderDrop(groups, id, cx, L) {
    const gs = groups.map((gr) => gr.filter((x) => x !== id));
    const flat = gs.flat();
    if (!flat.length) return groups;
    const lastId = flat[flat.length - 1];
    if (cx > L.items[lastId].x + L.cw + 6) gs.push([id]);
    else {
        let best = null, bd = Infinity;
        for (const fid of flat) {
            const c = L.items[fid].x + Math.min(L.step, L.cw) / 2;
            const d = Math.abs(cx - c);
            if (d < bd) { bd = d; best = { fid, c }; }
        }
        const gi = gs.findIndex((gr) => gr.includes(best.fid));
        const k = gs[gi].indexOf(best.fid);
        gs[gi].splice(cx < best.c ? k : k + 1, 0, id);
    }
    return gs.filter((gr) => gr.length);
}

// pointer drag of hand cards (works in rotated stage)
export function useCardDrag({ enabled, onTap, onDrop }) {
    const { toLocal } = useStage();
    const [drag, setDrag] = useState(null);
    const dragRef = useRef(null);
    const h = useRef({ enabled, onTap, onDrop, toLocal });
    useLayoutEffect(() => { h.current = { enabled, onTap, onDrop, toLocal }; });
    useEffect(() => {
        const mv = (e) => {
            const d = dragRef.current;
            if (!d) return;
            const p = h.current.toLocal(e.clientX, e.clientY);
            const dx = p.x - d.x, dy = p.y - d.y;
            if (!d.moved && Math.hypot(dx, dy) < 8) return;
            d.moved = true;
            setDrag({ id: d.id, dx, dy });
        };
        const up = (e) => {
            const d = dragRef.current;
            dragRef.current = null;
            if (!d) return;
            if (!d.moved) { h.current.onTap(d.id); return; }
            setDrag(null);
            h.current.onDrop(d.id, h.current.toLocal(e.clientX, e.clientY));
        };
        window.addEventListener('pointermove', mv);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', up);
        return () => {
            window.removeEventListener('pointermove', mv);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', up);
        };
    }, []);
    const onCardDown = useCallback((e, id) => {
        if (!h.current.enabled(id)) return;
        const p = h.current.toLocal(e.clientX, e.clientY);
        dragRef.current = { id, x: p.x, y: p.y, moved: false };
    }, []);
    return { drag, onCardDown };
}

// seconds left on a turn clock (ticks 4×/s, re-renders only when the number changes)
export function useTurnClock(active, startMs, secs, onTick) {
    const [left, setLeft] = useState(secs);
    const tickRef = useRef(onTick);
    useLayoutEffect(() => { tickRef.current = onTick; });
    useEffect(() => {
        if (!active) return undefined;
        let last = -1;
        const f = () => {
            const l = Math.max(0, Math.ceil(secs - (Date.now() - startMs) / 1000));
            if (l === last) return;
            last = l;
            setLeft(l);
            if (l > 0 && l <= 5 && tickRef.current) tickRef.current(l);
        };
        const t = setInterval(f, 250);
        const t0 = setTimeout(f, 0);
        return () => { clearInterval(t); clearTimeout(t0); };
    }, [active, startMs, secs]);
    return active ? left : secs;
}

// first-time "how to play" flag
export const readSeen = (k) => { try { return localStorage.getItem(k) === '1'; } catch { return true; } };
export const markSeen = (k) => { try { localStorage.setItem(k, '1'); } catch { /* ignore */ } };

// pauses the current human turn clock while the app is in the background
export function usePauseOnHide(onResume) {
    const cb = useRef(onResume);
    useLayoutEffect(() => { cb.current = onResume; });
    useEffect(() => {
        let hiddenAt = 0;
        const f = () => {
            if (document.hidden) hiddenAt = Date.now();
            else if (hiddenAt) { const away = Date.now() - hiddenAt; hiddenAt = 0; if (cb.current) cb.current(away); }
        };
        document.addEventListener('visibilitychange', f);
        return () => document.removeEventListener('visibilitychange', f);
    }, []);
}

// meld frame colours (pure sequence · sequence · set · one card away)
const FRAME_STYLE = {
    pure: { color: '#34d399' }, seq: { color: '#38bdf8' }, set: { color: '#fbbf24' },
    almostSeq: { color: '#7dd3fc', dashed: true }, almostSet: { color: '#fcd34d', dashed: true },
};
export const meldFrame = (kind) => FRAME_STYLE[kind] || null;

