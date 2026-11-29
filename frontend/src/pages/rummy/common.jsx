import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { PlayingCard, CardBack } from './Cards';

import PortraitAvatar from '../../components/Avatar';
// Shared pieces for both rummy tables: landscape stage, hand fan, drag, flights.

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const nextFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

// ── landscape stage ─────────────────────────────────────────────
// The table always renders in landscape. On a portrait screen the whole stage is
// rotated 90° with CSS; toLocal() maps screen (client) coordinates into stage space.
const StageCtx = createContext({ rotated: false, W: 800, H: 400, toLocal: (x, y) => ({ x, y }) });
export const useStage = () => useContext(StageCtx);

export function LandscapeStage({ children, background }) {
    const [vp, setVp] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
    useEffect(() => {
        const f = () => setVp({ w: window.innerWidth, h: window.innerHeight });
        window.addEventListener('resize', f);
        window.addEventListener('orientationchange', f);
        return () => { window.removeEventListener('resize', f); window.removeEventListener('orientationchange', f); };
    }, []);
    const rotated = vp.h > vp.w;
    const W = rotated ? vp.h : vp.w;
    const H = rotated ? vp.w : vp.h;
    const toLocal = useCallback((x, y) => (rotated ? { x: y, y: vp.w - x } : { x, y }), [rotated, vp.w]);
    const value = useMemo(() => ({ rotated, W, H, toLocal }), [rotated, W, H, toLocal]);
    return (
        <StageCtx.Provider value={value}>
            <div className="fixed inset-0 overflow-hidden text-white select-none" style={{ background: '#04140c' }}>
                <div className="absolute left-0 top-0 overflow-hidden"
                    style={{
                        width: W, height: H, transformOrigin: '0 0',
                        transform: rotated ? `translateX(${vp.w}px) rotate(90deg)` : 'none',
                        background,
                        paddingLeft: rotated ? 'env(safe-area-inset-top)' : 'env(safe-area-inset-left)',
                        paddingRight: rotated ? 'env(safe-area-inset-bottom)' : 'env(safe-area-inset-right)',
                    }}>
                    <style>{STAGE_CSS}</style>
                    {children}
                </div>
            </div>
        </StageCtx.Provider>
    );
}

const STAGE_CSS = `
@keyframes rummy-ring { 0% { stroke-dashoffset: 0; stroke: #fde047; } 70% { stroke: #fde047; } 100% { stroke-dashoffset: 100; stroke: #ef4444; } }
@keyframes rummy-ring-g { 0% { stroke-dashoffset: 0; stroke: #4ade80; } 70% { stroke: #a3e635; } 100% { stroke-dashoffset: 100; stroke: #ef4444; } }
@keyframes rummy-breathe { 0%,100% { box-shadow: 0 0 0 0 rgba(74,222,128,0); } 50% { box-shadow: 0 0 16px 4px rgba(74,222,128,0.5); } }
@keyframes rummy-pulse { 0%,100% { box-shadow: 0 0 0 2px rgba(253,224,71,0.55), 0 0 10px 2px rgba(253,224,71,0.25); } 50% { box-shadow: 0 0 0 2px rgba(253,224,71,0.95), 0 0 22px 6px rgba(253,224,71,0.45); } }
@keyframes rummy-glowg { 0%,100% { box-shadow: 0 0 0 2px rgba(74,222,128,0.6), 0 0 8px 2px rgba(74,222,128,0.2); } 50% { box-shadow: 0 0 0 2px rgba(74,222,128,1), 0 0 18px 5px rgba(74,222,128,0.45); } }
.rummy-breathe { animation: rummy-breathe 1.8s ease-in-out infinite; }
.rummy-pulse { animation: rummy-pulse 1.6s ease-in-out infinite; }
.rummy-glowg { animation: rummy-glowg 1.4s ease-in-out infinite; }
`;

export function useGeom() {
    const { toLocal } = useStage();
    const ref = useRef(toLocal);
    ref.current = toLocal;
    return useMemo(() => ({
        rect: (el) => {
            if (!el) return null;
            const r = el.getBoundingClientRect();
            const a = ref.current(r.left, r.top), b = ref.current(r.right, r.bottom);
            const left = Math.min(a.x, b.x), top = Math.min(a.y, b.y), right = Math.max(a.x, b.x), bottom = Math.max(a.y, b.y);
            return { left, top, right, bottom, width: right - left, height: bottom - top };
        },
        center: (el) => {
            if (!el) return null;
            const r = el.getBoundingClientRect();
            return ref.current(r.left + r.width / 2, r.top + r.height / 2);
        },
        point: (x, y) => ref.current(x, y),
    }), []);
}

export const inRect = (p, r, pad = 0) => !!(p && r && p.x > r.left - pad && p.x < r.right + pad && p.y > r.top - pad && p.y < r.bottom + pad);

// ── flights (cards flying between spots, in stage coordinates) ──
export function useFlights() {
    const [flights, setFlights] = useState([]);
    const fid = useRef(0);
    const fly = useCallback((from, to, card, faceUp, dur = 0.36, w = 46) => new Promise((res) => {
        if (!from || !to) { res(); return; }
        const id = ++fid.current;
        let done = false;
        const finish = () => {
            if (done) return;
            done = true;
            setFlights((f) => f.filter((x) => x.id !== id));
            res();
        };
        setFlights((f) => [...f, { id, from, to, card, faceUp, dur, w, finish }]);
        setTimeout(finish, dur * 1000 + 300);
    }), []);
    const clear = useCallback(() => setFlights([]), []);
    return { flights, fly, clearFlights: clear };
}

export function FlightLayer({ flights, wr }) {
    return (
        <div className="absolute inset-0 pointer-events-none z-40">
            {flights.map((f) => (
                <motion.div key={f.id} className="absolute left-0 top-0 drop-shadow-[0_8px_10px_rgba(0,0,0,0.45)]" style={{ width: f.w }}
                    initial={{ x: f.from.x - f.w / 2, y: f.from.y - f.w * 0.7, rotate: -10, scale: 0.92 }}
                    animate={{ x: f.to.x - f.w / 2, y: f.to.y - f.w * 0.7, rotate: 0, scale: 1 }}
                    transition={{ duration: f.dur, ease: [0.22, 0.9, 0.3, 1] }}
                    onAnimationComplete={f.finish}>
                    {f.faceUp && f.card ? <PlayingCard card={f.card} wr={wr} w={f.w} /> : <CardBack w={f.w} />}
                </motion.div>
            ))}
        </div>
    );
}

// ── avatar + timer ring ─────────────────────────────────────────
export function TimerRing({ secs, size, offset = 0, green }) {
    const r = size / 2 - 2.5;
    return (
        <svg className="absolute inset-0 -rotate-90 pointer-events-none" width={size} height={size}>
            <circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(0,0,0,0.35)" strokeWidth="4" fill="none" />
            <circle cx={size / 2} cy={size / 2} r={r} strokeWidth="4" fill="none" pathLength="100" strokeDasharray="100" strokeLinecap="round"
                style={{ animation: `${green ? 'rummy-ring-g' : 'rummy-ring'} ${secs}s linear forwards`, animationDelay: `-${offset}s` }} />
        </svg>
    );
}

export function Avatar({ p, size = 44, dim, level }) {
    if (/^a\d+$/.test(p?.avatar || '')) {
        return (
            <div className="relative" style={{ width: size, height: size, filter: dim ? 'grayscale(0.85) brightness(0.7)' : undefined }}>
                <PortraitAvatar id={p.avatar} size={size} ring="rgba(255,255,255,0.8)" />
                {level != null && <span className="absolute -bottom-1 -left-1 min-w-[18px] h-[18px] px-1 rounded-full bg-sky-500 text-[10px] font-black grid place-items-center border border-white/80">{level}</span>}
            </div>
        );
    }
    return (
        <div className="relative" style={{ width: size, height: size }}>
            <div className="w-full h-full rounded-full grid place-items-center border-2 border-white/75 shadow-[0_4px_10px_rgba(0,0,0,0.45)] overflow-hidden"
                style={{
                    fontSize: size * 0.5,
                    background: `radial-gradient(circle at 35% 28%, #ffffffaa 0%, ${p.color} 45%, #00000088 120%)`,
                    filter: dim ? 'grayscale(0.85) brightness(0.7)' : undefined,
                }}>
                <span className="relative font-black text-white drop-shadow">{p.avatar}</span>
            </div>
            {level != null && (
                <span className="absolute -bottom-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full grid place-items-center text-[9px] font-black text-sky-950 bg-gradient-to-b from-sky-200 to-sky-400 border border-white/80 shadow">{level}</span>
            )}
        </div>
    );
}

// ── hand layout + fan ───────────────────────────────────────────
export function handLayout(groups, W, cw) {
    const n = groups.reduce((t, g) => t + g.length, 0);
    const ch = Math.round(cw * 1.4);
    const ng = groups.length;
    let gap = Math.round(cw * 0.2);
    let step = n > 1 ? (W - cw - gap * (ng - 1)) / (n - 1) : 0;
    if (n > 1 && step < cw * 0.3) { gap = 5; step = (W - cw - gap * (ng - 1)) / (n - 1); }
    step = Math.min(step, cw * 0.66);
    const total = cw + step * Math.max(0, n - 1) + gap * Math.max(0, ng - 1);
    let x = (W - total) / 2;
    const items = {};
    const spans = [];
    let order = 0;
    groups.forEach((gr, gi) => {
        const x0 = x;
        gr.forEach((id, k) => { items[id] = { x, gi, k, order: order++ }; x += step; });
        const lastX = x - step;
        spans.push({ x0, x1: gi === ng - 1 ? lastX + cw : lastX + step + gap * 0.5, lastX });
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

export function HandFan({ groups, cmap, wr, L, width, height, lift = 14, selected, hidden, glowId, drag, onCardDown, handRef, footer, strip }) {
    return (
        <div ref={handRef} className="relative" style={{ width, height }}>
            {groups.flat().map((id) => {
                const c = cmap[id];
                const it = L.items[id];
                if (!c || !it) return null;
                const sel = selected.includes(id);
                const dragging = drag && drag.id === id;
                const glow = id === glowId;
                const st = strip ? strip(it.gi) : null;
                return (
                    <motion.div key={id} data-rcard={id} className="absolute left-0 top-0 touch-none cursor-pointer"
                        style={{ zIndex: dragging ? 60 : it.order + 1, width: L.cw }}
                        initial={false}
                        animate={{
                            x: it.x + (dragging ? drag.dx : 0),
                            y: lift + (sel ? -lift : 0) + (dragging ? drag.dy : 0),
                            opacity: hidden.has(id) ? 0 : 1,
                            scale: dragging ? 1.07 : 1,
                        }}
                        transition={dragging ? { duration: 0 } : { type: 'spring', stiffness: 520, damping: 38, opacity: { duration: 0.12 } }}
                        onPointerDown={(e) => onCardDown(e, id)}>
                        <div className="relative" style={{
                            borderRadius: L.cw * 0.1,
                            boxShadow: sel ? '0 0 0 2px #facc15, 0 10px 18px rgba(0,0,0,0.5)'
                                : glow ? '0 0 0 2px rgba(125,211,252,0.9), 0 4px 10px rgba(0,0,0,0.4)'
                                    : '0 3px 8px rgba(0,0,0,0.4)',
                        }}>
                            <PlayingCard card={c} wr={wr} w={L.cw} />
                            {st && <div className="absolute left-[3%] right-[3%] bottom-[2px] h-[5px] rounded-b-[6px]" style={{ background: st }} />}
                        </div>
                    </motion.div>
                );
            })}
            {footer && groups.map((gr, gi) => (L.spans[gi] ? <React.Fragment key={`f${gi}`}>{footer(gr, gi, L.spans[gi])}</React.Fragment> : null))}
        </div>
    );
}

// pointer drag of hand cards (works in rotated stage)
export function useCardDrag({ enabled, onTap, onDrop }) {
    const { toLocal } = useStage();
    const [drag, setDrag] = useState(null);
    const dragRef = useRef(null);
    const h = useRef({});
    h.current = { enabled, onTap, onDrop, toLocal };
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
            h.current.onDrop(d.id, h.current.toLocal(e.clientX, e.clientY));
            setDrag(null);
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

export function MiniGroups({ groups, wr, w = 22, label }) {
    if (!groups || !groups.length) return null;
    return (
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar pt-1 pb-0.5">
            {groups.map((g, gi) => (
                <div key={gi} className="shrink-0 flex flex-col items-start">
                    <div className="flex">
                        {g.map((c, i) => (
                            <div key={c.id} style={{ marginLeft: i ? -w * 0.48 : 0 }} className="drop-shadow-[0_1px_1px_rgba(0,0,0,0.4)]">
                                <PlayingCard card={c} wr={wr} w={w} />
                            </div>
                        ))}
                    </div>
                    {label && g.length > 1 && label(g)}
                </div>
            ))}
        </div>
    );
}

export function ChipIcon({ size = 14 }) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" className="shrink-0">
            <circle cx="12" cy="12" r="11" fill="#f2c14e" stroke="#9a6a00" strokeWidth="1.2" />
            <circle cx="12" cy="12" r="7.5" fill="#e0a91b" stroke="#fff3c4" strokeWidth="1.4" strokeDasharray="2.4 2" />
            <circle cx="12" cy="12" r="4" fill="#fff3c4" opacity="0.9" />
        </svg>
    );
}

export function ChipBadge({ chips, small }) {
    return (
        <div className={`flex items-center gap-1.5 rounded-full bg-black/40 border border-amber-200/25 shadow-inner ${small ? 'pl-1 pr-2.5 py-0.5' : 'pl-1.5 pr-3 py-1'}`}>
            <ChipIcon size={small ? 18 : 22} />
            <span className={`font-black text-amber-100 tabular-nums ${small ? 'text-[12px]' : 'text-[13px]'}`}>{chips.toLocaleString('en-IN')}</span>
        </div>
    );
}
