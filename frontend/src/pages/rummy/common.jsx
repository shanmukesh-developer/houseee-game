import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Home as HomeIcon, LayoutGrid, RotateCcw, Crown, Sparkles, Smartphone, Star, Target } from 'lucide-react';
import { PlayingCard, CardBack } from './Cards';
import PortraitAvatar from '../../components/Avatar';
import { StageCtx, useViewport, useTurnClock } from './stage';
import { ringBurst, burst as rushBurst } from '../../utils/rush';

// Shared visual pieces for both rummy tables (hooks + helpers live in stage.js).

// ── landscape stage ─────────────────────────────────────────────
export function LandscapeStage({ children }) {
    const vp = useViewport();
    const rotated = vp.h > vp.w;
    const W = rotated ? vp.h : vp.w;
    const H = rotated ? vp.w : vp.h;
    const value = React.useMemo(() => ({
        rotated, W, H,
        toLocal: (x, y) => (rotated ? { x: y, y: vp.w - x } : { x, y }),
    }), [rotated, W, H, vp.w]);
    const [hint, setHint] = useState(rotated);
    useEffect(() => {
        if (!hint) return undefined;
        const t = setTimeout(() => setHint(false), 2800);
        return () => clearTimeout(t);
    }, [hint]);
    // focus/scrollIntoView must never pan the clipped stage
    const keepPut = (e) => { if (e.currentTarget.scrollLeft || e.currentTarget.scrollTop) { e.currentTarget.scrollLeft = 0; e.currentTarget.scrollTop = 0; } };
    return (
        <StageCtx.Provider value={value}>
            <div className="fixed inset-0 overflow-hidden text-white select-none" style={{ background: '#03100a' }} onScroll={keepPut}>
                <div className="absolute left-0 top-0 overflow-hidden" onScroll={keepPut}
                    style={{
                        width: W, height: H, transformOrigin: '0 0',
                        transform: rotated ? `translateX(${vp.w}px) rotate(90deg)` : 'none',
                        paddingLeft: rotated ? 'env(safe-area-inset-top)' : 'env(safe-area-inset-left)',
                        paddingRight: rotated ? 'env(safe-area-inset-bottom)' : 'env(safe-area-inset-right)',
                    }}>
                    <style>{STAGE_CSS}</style>
                    <TableFelt />
                    {children}
                    <AnimatePresence>
                        {hint && (
                            <motion.div key="rot" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}
                                className="absolute left-1/2 top-[38%] -translate-x-1/2 -translate-y-1/2 z-[90] pointer-events-none flex items-center gap-3 px-5 py-3 rounded-2xl bg-black/75 border border-white/15 shadow-2xl">
                                <Smartphone size={26} className="rummy-rotphone text-amber-200" />
                                <div className="text-[13px] font-bold leading-tight">Turn your phone sideways<div className="text-[11px] font-semibold text-white/60">The table plays in landscape</div></div>
                            </motion.div>
                        )}
                    </AnimatePresence>
                </div>
            </div>
        </StageCtx.Provider>
    );
}

// tiny static felt-fibre texture (rasterised once by the browser, then tiled)
const FELT_NOISE = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.55 0"/></filter><rect width="180" height="180" filter="url(#n)" opacity="0.5"/></svg>')}")`;

// Premium casino table: dark lounge → padded leather rim with gold inlay → lit felt.
// Everything is static gradients/box-shadows (painted once, composited after) — zero per-frame cost.
const ROOM_PATTERN = 'repeating-linear-gradient(45deg, rgba(255,255,255,0.018) 0 2px, transparent 2px 14px), repeating-linear-gradient(-45deg, rgba(255,255,255,0.018) 0 2px, transparent 2px 14px)';
export function TableFelt() {
    return (
        <div className="absolute inset-0 pointer-events-none" style={{ transform: 'translateZ(0)', contain: 'strict' }}>
            {/* lounge around the table */}
            <div className="absolute inset-0" style={{ background: 'radial-gradient(ellipse 80% 90% at 50% 45%, #10241a 0%, #07130d 55%, #020604 100%)' }} />
            <div className="absolute inset-0" style={{ backgroundImage: ROOM_PATTERN }} />
            {/* table: padded leather rim */}
            <div className="absolute" style={{
                left: 6, right: 6, top: 4, bottom: 4, borderRadius: '42% / 50%',
                background: 'linear-gradient(180deg, #6b3d1c 0%, #4a260f 22%, #2c1607 60%, #1a0c03 100%)',
                boxShadow: '0 18px 40px rgba(0,0,0,0.75), inset 0 2px 0 rgba(255,214,160,0.35), inset 0 -3px 6px rgba(0,0,0,0.6)',
            }}>
                {/* stitched seam on the leather */}
                <div className="absolute" style={{ inset: 6, borderRadius: '42% / 50%', border: '1.5px dashed rgba(255,214,160,0.22)' }} />
                {/* gold inlay + felt */}
                <div className="absolute overflow-hidden" style={{
                    inset: 15, borderRadius: '41% / 50%',
                    background: 'radial-gradient(ellipse 70% 75% at 50% 40%, #3dbb78 0%, #28935a 30%, #176a3d 58%, #0d4527 82%, #082d19 100%)',
                    boxShadow: '0 0 0 2px #c9a24e, 0 0 0 3.5px rgba(80,50,10,0.9), inset 0 0 0 1px rgba(255,240,200,0.35), inset 0 10px 28px rgba(0,0,0,0.45), inset 0 0 70px 10px rgba(0,0,0,0.42)',
                }}>
                    <div className="absolute inset-0 opacity-[0.12] mix-blend-overlay" style={{ backgroundImage: FELT_NOISE }} />
                    {/* warm overhead light pool */}
                    <div className="absolute inset-0" style={{ background: 'radial-gradient(ellipse 48% 42% at 50% 38%, rgba(255,250,220,0.16), transparent 72%)' }} />
                    {/* faint betting-line oval */}
                    <div className="absolute" style={{ left: '14%', right: '14%', top: '16%', bottom: '24%', borderRadius: '50%', border: '1.5px solid rgba(255,255,255,0.07)' }} />
                    {/* centre emblem */}
                    <svg className="absolute left-1/2 top-[44%] -translate-x-1/2 -translate-y-1/2 opacity-[0.09]" width="230" height="150" viewBox="0 0 230 150">
                        <ellipse cx="115" cy="75" rx="110" ry="70" fill="none" stroke="#fff" strokeWidth="2" />
                        <ellipse cx="115" cy="75" rx="100" ry="61" fill="none" stroke="#fff" strokeWidth="1" strokeDasharray="3 5" />
                        <text x="115" y="70" textAnchor="middle" fontSize="34" fontWeight="900" fill="#fff" fontFamily="Outfit, sans-serif" letterSpacing="4">SV</text>
                        <text x="115" y="98" textAnchor="middle" fontSize="13" fontWeight="800" fill="#fff" fontFamily="Outfit, sans-serif" letterSpacing="7">RUMMY CLUB</text>
                    </svg>
                </div>
                {/* glossy highlight along the top of the rim */}
                <div className="absolute" style={{ left: '12%', right: '12%', top: 2, height: 6, borderRadius: 99, background: 'linear-gradient(90deg, transparent, rgba(255,226,180,0.35), transparent)' }} />
            </div>
        </div>
    );
}

const STAGE_CSS = `
@keyframes rummy-ringdash { from { stroke-dashoffset: 0; } to { stroke-dashoffset: 100; } }
@keyframes rummy-fade { 0%,100% { opacity: .25; } 50% { opacity: 1; } }
@keyframes rummy-spark { 0% { transform: translate(-50%,-50%) translate(0,0) scale(1) rotate(0deg); opacity: 1; } 100% { transform: translate(-50%,-50%) translate(var(--dx), var(--dy)) scale(.15) rotate(160deg); opacity: 0; } }
@keyframes rummy-float { 0% { transform: translate(-50%,-30%) scale(.6); opacity: 0; } 14% { transform: translate(-50%,-70%) scale(1.15); opacity: 1; } 28% { transform: translate(-50%,-80%) scale(1); } 75% { opacity: 1; } 100% { transform: translate(-50%,-190%) scale(1); opacity: 0; } }
@keyframes rummy-rot { 0%,20% { transform: rotate(0deg); } 55%,100% { transform: rotate(-90deg); } }
@keyframes rummy-shine { 0% { transform: translateX(-120%) skewX(-18deg); } 60%,100% { transform: translateX(260%) skewX(-18deg); } }
@keyframes rummy-bob { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-3px); } }
.rummy-rotphone { animation: rummy-rot 1.6s ease-in-out infinite; }
.rummy-pulse, .rummy-glowg, .rummy-breathe, .rummy-glowb { position: relative; }
.rummy-pulse::after, .rummy-glowg::after, .rummy-breathe::after, .rummy-glowb::after { content: ''; position: absolute; inset: -3px; border-radius: inherit; pointer-events: none; animation: rummy-fade 1.6s ease-in-out infinite; }
.rummy-pulse::after { box-shadow: 0 0 0 2px #fde047, 0 0 18px 5px rgba(253,224,71,.45); }
.rummy-glowg::after { box-shadow: 0 0 0 2px #4ade80, 0 0 16px 4px rgba(74,222,128,.45); animation-duration: 1.3s; }
.rummy-glowb::after { box-shadow: 0 0 0 2px #fbbf24, 0 0 16px 5px rgba(251,191,36,.55); animation-duration: 1.1s; }
.rummy-breathe::after { inset: -2px; border-radius: 9999px; box-shadow: 0 0 16px 5px rgba(74,222,128,.45); animation-duration: 2s; }
.rummy-shine { position: absolute; inset: 0; overflow: hidden; border-radius: inherit; pointer-events: none; }
.rummy-shine::before { content: ''; position: absolute; top: 0; bottom: 0; width: 40%; background: linear-gradient(90deg, transparent, rgba(255,255,255,.55), transparent); animation: rummy-shine 2.6s ease-in-out infinite; }
.rummy-bob { animation: rummy-bob 1.8s ease-in-out infinite; }
`;

// ── flights: cards toss along a soft arc (transform only) ───────
export function FlightLayer({ flights, wr }) {
    const list = useSyncExternalStore(flights.subscribe, flights.get);
    return (
        <div className="absolute inset-0 pointer-events-none z-40">
            {list.map((f) => {
                const x0 = f.from.x - f.w / 2, y0 = f.from.y - f.w * 0.7;
                const x1 = f.to.x - f.w / 2, y1 = f.to.y - f.w * 0.7;
                const arc = Math.min(46, Math.hypot(x1 - x0, y1 - y0) * 0.16);
                const ym = Math.min(y0, y1) - arc;
                return (
                    <motion.div key={f.id} className="absolute left-0 top-0" style={{ width: f.w, willChange: 'transform' }}
                        initial={{ x: x0, y: y0, rotate: f.spin, scale: 0.94 }}
                        animate={{ x: x1, y: [y0, ym, y1], rotate: 0, scale: [0.94, 1.08, 1] }}
                        transition={{
                            x: { duration: f.dur, ease: [0.3, 0.7, 0.35, 1] },
                            y: { duration: f.dur, times: [0, 0.42, 1], ease: ['easeOut', 'easeIn'] },
                            rotate: { duration: f.dur, ease: 'easeOut' },
                            scale: { duration: f.dur, times: [0, 0.45, 1] },
                        }}
                        onAnimationComplete={f.finish}>
                        <div style={{ borderRadius: f.w * 0.1, boxShadow: '0 10px 14px rgba(0,0,0,0.38)' }}>
                            {f.faceUp && f.card ? <PlayingCard card={f.card} wr={wr} w={f.w} /> : <CardBack w={f.w} />}
                        </div>
                    </motion.div>
                );
            })}
        </div>
    );
}

// ── particles + floating text ───────────────────────────────────
export function FxLayer({ fx }) {
    const list = useSyncExternalStore(fx.subscribe, fx.get);
    return (
        <div className="absolute inset-0 pointer-events-none z-[45]">
            {list.map((f) => (f.type === 'burst' ? (
                <div key={f.id} className="absolute" style={{ left: f.x, top: f.y }}>
                    {f.parts.map((p, i) => (
                        <span key={i} className="absolute left-0 top-0" style={{
                            width: p.s, height: p.s, background: p.c, borderRadius: p.star ? 2 : 9999,
                            boxShadow: `0 0 6px ${p.c}`, '--dx': `${p.dx}px`, '--dy': `${p.dy}px`,
                            animation: `rummy-spark 800ms cubic-bezier(.15,.75,.3,1) ${p.delay}ms both`,
                        }} />
                    ))}
                </div>
            ) : (
                <div key={f.id} className={`absolute font-display font-black whitespace-nowrap ${f.big ? 'text-[26px]' : 'text-[17px]'}`}
                    style={{ left: f.x, top: f.y, color: f.color, textShadow: '0 2px 0 rgba(0,0,0,0.55), 0 0 12px rgba(0,0,0,0.35)', animation: 'rummy-float 1250ms cubic-bezier(.2,.9,.3,1) both' }}>
                    {f.text}
                </div>
            )))}
        </div>
    );
}

// ── avatar + calm turn ring (amber / red only in the last 10 s) ──
export function TimerRing({ secs, size, offset = 0, left }) {
    const r = size / 2 - 3;
    const col = left == null || left > 10 ? '#5eead4' : left > 5 ? '#fbbf24' : '#f43f5e';
    return (
        <svg className="absolute inset-0 -rotate-90 pointer-events-none" width={size} height={size}>
            <circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(0,0,0,0.4)" strokeWidth="5" fill="none" />
            <circle cx={size / 2} cy={size / 2} r={r} stroke={col} strokeWidth="5" fill="none" pathLength="100" strokeDasharray="100" strokeLinecap="round"
                style={{ transition: 'stroke 0.6s ease', animation: `rummy-ringdash ${secs}s steps(${Math.max(8, Math.round(secs * 8))}, end) forwards`, animationDelay: `-${offset}s` }} />
        </svg>
    );
}

export function Avatar({ p, size = 44, dim, level }) {
    if (/^a\d+$/.test(p?.avatar || '')) {
        return (
            <div className="relative" style={{ width: size, height: size, filter: dim ? 'grayscale(0.85) brightness(0.7)' : undefined }}>
                <PortraitAvatar id={p.avatar} size={size} ring="rgba(255,255,255,0.8)" />
                {level != null && <span className="absolute -bottom-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full grid place-items-center text-[10px] font-black text-sky-950 bg-gradient-to-b from-sky-200 to-sky-400 border border-white/80 shadow">{level}</span>}
            </div>
        );
    }
    return (
        <div className="relative" style={{ width: size, height: size }}>
            <div className="w-full h-full rounded-full grid place-items-center border-2 border-white/80 shadow-[0_4px_10px_rgba(0,0,0,0.45)] overflow-hidden"
                style={{
                    fontSize: size * 0.5,
                    background: `radial-gradient(circle at 35% 28%, #ffffffaa 0%, ${p.color || '#facc15'} 45%, #00000088 120%)`,
                    filter: dim ? 'grayscale(0.85) brightness(0.7)' : undefined,
                }}>
                <span className="relative font-black text-white drop-shadow">{p.avatar}</span>
            </div>
            {level != null && (
                <span className="absolute -bottom-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full grid place-items-center text-[10px] font-black text-sky-950 bg-gradient-to-b from-sky-200 to-sky-400 border border-white/80 shadow">{level}</span>
            )}
        </div>
    );
}

function RingFrom({ startMs, secs, size, left }) {
    const [offset] = useState(() => (startMs ? Math.min(secs, Math.max(0, (Date.now() - startMs) / 1000)) : 0));
    return <TimerRing secs={secs} size={size} offset={offset} left={left} />;
}

// own-turn clock: ring + last-10s badge; ticks re-render only this small component
export function TurnClock({ active, startMs, secs, size, onTick }) {
    const left = useTurnClock(active, startMs, secs, onTick);
    if (!active) return null;
    return (
        <>
            <RingFrom key={startMs} startMs={startMs} secs={secs} size={size} left={left} />
            {left <= 10 && (
                <motion.span key={left} initial={{ scale: 1.4 }} animate={{ scale: 1 }}
                    className={`absolute -top-1 -right-1 z-10 min-w-[22px] h-[22px] px-1 rounded-full grid place-items-center text-[12px] font-black border border-white/70 shadow ${left <= 5 ? 'bg-rose-500' : 'bg-amber-500 text-amber-950'}`}>{left}</motion.span>
            )}
        </>
    );
}

// ── hand fan ────────────────────────────────────────────────────
const SPRING = { type: 'spring', stiffness: 560, damping: 36, mass: 0.8, opacity: { duration: 0.12 } };
const NOW = { duration: 0 };
const HandCard = React.memo(function HandCard({ id, c, wr, cw, x, y, z, hide, sel, glow, dragging, ddx, ddy, bounty, strip, onCardDown }) {
    return (
        <motion.div data-rcard={id} className="absolute left-0 top-0 touch-none cursor-pointer"
            style={{ zIndex: dragging ? 60 : z, width: cw, willChange: 'transform' }}
            initial={false}
            animate={{ x: x + ddx, y: y + ddy, opacity: hide ? 0 : 1, scale: dragging ? 1.08 : 1, rotate: dragging ? Math.max(-8, Math.min(8, ddx * 0.03)) : 0 }}
            transition={dragging ? NOW : SPRING}
            onPointerDown={(e) => onCardDown(e, id)}>
            <div className="relative" style={{
                borderRadius: cw * 0.1,
                boxShadow: sel ? '0 0 0 2.5px #facc15, 0 12px 18px rgba(0,0,0,0.5)'
                    : glow ? '0 0 0 2px rgba(125,211,252,0.95), 0 4px 10px rgba(0,0,0,0.4)'
                        : '-5px 3px 9px rgba(0,0,0,0.42), -1px 0 0 rgba(0,0,0,0.08)',
            }}>
                <PlayingCard card={c} wr={wr} w={cw} bounty={bounty} />
                {strip && <div className="absolute left-[3%] right-[3%] bottom-[2px] h-[5px] rounded-b-[6px]" style={{ background: strip }} />}
            </div>
        </motion.div>
    );
});

export function HandFan({ groups, cmap, wr, L, width, height, lift = 14, selected, hidden, glowId, drag, onCardDown, handRef, footer, strip, isBounty, frameOf }) {
    return (
        <div ref={handRef} className="relative" style={{ width, height }}>
            {frameOf && groups.map((gr, gi) => {
                const sp = L.spans[gi];
                const fr = sp && gr.length > 1 ? frameOf(gr) : null;
                if (!fr) return null;
                return (
                    <div key={`fr${gi}`} className="absolute pointer-events-none" style={{
                        left: sp.x0 - 6, top: lift - 6, width: sp.right - sp.x0 + 12, height: L.ch + 12, zIndex: 0,
                        borderRadius: Math.round(L.cw * 0.16), border: `2px ${fr.dashed ? 'dashed' : 'solid'} ${fr.color}`,
                        background: fr.dashed ? 'transparent' : `linear-gradient(180deg, ${fr.color}26, ${fr.color}0d)`,
                        boxShadow: fr.dashed ? 'none' : `0 0 14px -2px ${fr.color}99, inset 0 1px 0 rgba(255,255,255,0.25)`,
                    }} />
                );
            })}
            {groups.flat().map((id) => {
                const c = cmap[id];
                const it = L.items[id];
                if (!c || !it) return null;
                const sel = selected.includes(id);
                const dragging = !!(drag && drag.id === id);
                return (
                    <HandCard key={id} id={id} c={c} wr={wr} cw={L.cw} x={it.x} y={lift + (sel ? -lift : 0)} z={it.order + 1}
                        hide={hidden.has(id)} sel={sel} glow={id === glowId} dragging={dragging}
                        ddx={dragging ? drag.dx : 0} ddy={dragging ? drag.dy : 0}
                        bounty={isBounty ? isBounty(c) : false} strip={strip ? strip(it.gi) : null} onCardDown={onCardDown} />
                );
            })}
            {footer && groups.map((gr, gi) => (L.spans[gi] ? <React.Fragment key={`f${gi}`}>{footer(gr, gi, L.spans[gi])}</React.Fragment> : null))}
        </div>
    );
}

export function MiniGroups({ groups, wr, w = 22, label, isBounty }) {
    if (!groups || !groups.length) return null;
    return (
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar pt-1 pb-0.5">
            {groups.map((g, gi) => (
                <div key={gi} className="shrink-0 flex flex-col items-start">
                    <div className="flex">
                        {g.map((c, i) => (
                            <div key={c.id} style={{ marginLeft: i ? -w * 0.48 : 0 }} className="drop-shadow-[0_1px_1px_rgba(0,0,0,0.4)]">
                                <PlayingCard card={c} wr={wr} w={w} bounty={isBounty ? isBounty(c) : false} />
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

// ── bounty card pill (the twist) ────────────────────────────────
export function BountyPill({ card, bonus, claimed, claimedBy, wr }) {
    if (!card) return null;
    return (
        <div className={`flex items-center gap-1.5 h-[26px] pl-1 pr-2 rounded-full border shadow-[0_2px_6px_rgba(0,0,0,0.35)] ${claimed ? 'bg-black/45 border-white/15' : 'bg-gradient-to-b from-[#4a2c0a]/95 to-[#2a1704]/95 border-amber-300/60'}`}>
            <div className="relative -my-1" style={{ opacity: claimed ? 0.55 : 1 }}>
                <PlayingCard card={card} wr={wr} w={17} />
            </div>
            <Star size={12} className={claimed ? 'text-white/40' : 'text-amber-300 fill-amber-300'} />
            <span className={`text-[11px] font-black whitespace-nowrap ${claimed ? 'text-white/55' : 'text-amber-100'}`}>
                {claimed ? `${claimedBy} took it` : `Bounty +${bonus}`}
            </span>
        </div>
    );
}

// ── first-time how-to card ──────────────────────────────────────
export function HowToCard({ open, title, lines, onPlay }) {
    return (
        <AnimatePresence>
            {open && (
                <motion.div key="howto" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                    className="absolute inset-0 z-[75] grid place-items-center p-3 bg-black/60">
                    <motion.div initial={{ scale: 0.85, y: 18 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 20 }}
                        className="w-full max-w-[460px] max-h-full overflow-y-auto no-scrollbar rounded-[24px] p-[2px] shadow-2xl"
                        style={{ background: 'linear-gradient(180deg,#f3d9a4,#a16207 60%,#f3d9a4)' }}>
                        <div className="rounded-[22px] px-4 py-3.5" style={{ background: 'linear-gradient(180deg,#1b4d34,#0a2116)' }}>
                            <div className="text-[10px] font-black tracking-[0.3em] text-amber-200/70">HOW TO PLAY</div>
                            <div className="font-display font-extrabold text-xl leading-tight">{title}</div>
                            <div className="mt-2.5 space-y-2">
                                {lines.map(([h, d], i) => (
                                    <div key={h} className="flex gap-2.5 items-start">
                                        <span className="mt-0.5 w-6 h-6 shrink-0 rounded-full grid place-items-center text-[12px] font-black text-amber-950 bg-gradient-to-b from-amber-200 to-amber-400 shadow">{i + 1}</span>
                                        <div className="text-[12px] leading-snug text-white/80"><b className="text-white">{h}</b> — {d}</div>
                                    </div>
                                ))}
                            </div>
                            <button onClick={onPlay}
                                className="mt-3.5 w-full min-h-[46px] rounded-2xl font-display font-black text-[17px] text-amber-950 bg-gradient-to-b from-amber-200 to-amber-500 shadow-[0_4px_0_#7c4a03] active:translate-y-[2px] active:shadow-[0_2px_0_#7c4a03] relative overflow-hidden">
                                <span className="rummy-shine" /> Let&apos;s play
                            </button>
                        </div>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
}

// ── end-of-round card (shared by both modes) ────────────────────
function CountUp({ value, prefix = '' }) {
    const ref = useRef(null);
    useEffect(() => {
        const el = ref.current;
        if (!el) return undefined;
        let raf = 0;
        const t0 = performance.now();
        const tick = (t) => {
            const k = Math.min(1, (t - t0) / 800);
            const v = Math.round(value * (1 - Math.pow(1 - k, 3)));
            el.textContent = `${v > 0 ? prefix : ''}${v.toLocaleString('en-IN')}`;
            if (k < 1) raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [value, prefix]);
    return <span ref={ref}>0</span>;
}

export function RoundEndCard({ open, won, winner, title, subtitle, delta, xp, trophies, levelUp, level, extras = [], nextGoal, onHome, onLobby, onNext, nextLabel, nextOk, children }) {
    const celebrRef = useRef(null);
    useEffect(() => {
        if (!open || !won) return undefined;
        const t = setTimeout(() => {
            const r = celebrRef.current?.getBoundingClientRect();
            const x = r ? r.left + r.width / 2 : window.innerWidth / 2;
            const y = r ? r.top + r.height / 2 : window.innerHeight * 0.42;
            ringBurst(x, y, { color: '#fde047', size: 64, scale: 3.2, duration: 0.7 });
            rushBurst(x, y, { count: 16, spread: 95, size: 7 });
        }, 180);
        return () => clearTimeout(t);
    }, [open, won]);

    return (
        <AnimatePresence>
            {open && (
                <motion.div key="end" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                    className="absolute inset-0 z-50 grid place-items-center bg-black/65 p-2.5">
                    <motion.div initial={{ scale: 0.86, y: 26 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 20 }}
                        className="w-full max-w-[720px] max-h-full rounded-[24px] p-[2px] shadow-2xl flex"
                        style={{ background: won ? 'linear-gradient(160deg,#fde68a,#b45309 55%,#fde68a)' : 'linear-gradient(160deg,#94a3b8,#334155 55%,#94a3b8)' }}>
                        <div className="flex-1 min-h-0 rounded-[22px] overflow-hidden flex" style={{ background: 'linear-gradient(180deg,#184a32,#06180f)' }}>
                            {/* left: result */}
                            <div className="relative w-[180px] shrink-0 flex flex-col items-center justify-center text-center px-3 py-3 border-r border-white/10"
                                style={{ background: won ? 'radial-gradient(ellipse at 50% 30%, rgba(251,191,36,0.28), transparent 70%)' : 'radial-gradient(ellipse at 50% 30%, rgba(148,163,184,0.18), transparent 70%)' }}>
                                <div ref={celebrRef} className="relative">
                                    {winner && <Avatar p={winner} size={54} />}
                                    <motion.div initial={{ scale: 0, rotate: -30, y: 6 }} animate={{ scale: 1, rotate: -12, y: 0 }} transition={{ delay: 0.25, type: 'spring', stiffness: 420, damping: 12 }}
                                        className="absolute -top-4 -left-3"><Crown size={26} className="text-amber-300 fill-amber-300 drop-shadow" /></motion.div>
                                </div>
                                <div className="mt-1.5 font-display font-extrabold text-[17px] leading-tight">{title}</div>
                                <div className="text-[11px] text-emerald-100/70 leading-snug">{subtitle}</div>
                                <div className={`mt-1.5 flex items-center gap-1 font-display font-black text-[30px] leading-none tabular-nums ${delta >= 0 ? 'text-amber-200' : 'text-rose-200'}`}
                                    style={{ textShadow: '0 3px 0 rgba(0,0,0,0.35)' }}>
                                    <ChipIcon size={24} />{delta < 0 && '−'}<CountUp value={Math.abs(delta)} prefix={delta > 0 ? "+" : ""} />
                                </div>
                                <div className="mt-1 text-[11px] font-bold text-sky-200">+{xp} XP{trophies ? ` · 🏆 +${trophies}` : ''}</div>
                                {levelUp > 0 && (
                                    <div className="mt-1.5 flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-400/20 border border-sky-300/35 text-sky-100 font-black text-[11px]">
                                        <Sparkles size={12} /> Level {level}!
                                    </div>
                                )}
                                {extras.map((x) => (
                                    <motion.div key={x} initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.5, type: 'spring', stiffness: 400, damping: 14 }}
                                        className="mt-1.5 flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-300/20 border border-amber-200/40 text-amber-100 font-black text-[11px]">
                                        <Star size={11} className="fill-amber-300 text-amber-300" /> {x}
                                    </motion.div>
                                ))}
                            </div>
                            {/* right: rows + actions */}
                            <div className="flex-1 min-w-0 flex flex-col p-2.5">
                                <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar rounded-2xl bg-black/25 border border-white/10">{children}</div>
                                {nextGoal && (
                                    <div className="mt-1.5 flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-amber-300/10 border border-amber-200/25 text-amber-100 text-[11px] font-bold leading-tight">
                                        <Target size={13} className="shrink-0 text-amber-300" />
                                        <span>{nextGoal}</span>
                                    </div>
                                )}
                                <div className="mt-2 flex gap-2">
                                    <button onClick={onHome} aria-label="Home" className="w-[48px] min-h-[46px] rounded-2xl bg-white/10 border border-white/15 grid place-items-center"><HomeIcon size={19} /></button>
                                    <button onClick={onLobby} className="flex-1 min-h-[46px] rounded-2xl bg-white/10 border border-white/15 font-bold text-[14px] flex items-center justify-center gap-1.5"><LayoutGrid size={16} /> Lobby</button>
                                    <button onClick={onNext}
                                        className="relative overflow-hidden flex-[1.6] min-h-[46px] rounded-2xl font-display font-black text-[15px] text-amber-950 bg-gradient-to-b from-amber-200 to-amber-500 shadow-[0_4px_0_#7c4a03] active:translate-y-[2px] active:shadow-[0_2px_0_#7c4a03] flex items-center justify-center gap-1.5">
                                        {nextOk && <span className="rummy-shine" />}
                                        <RotateCcw size={16} /> {nextLabel}
                                    </button>
                                </div>
                                <div className="mt-1 text-center text-[10px] text-emerald-100/45">Coins only · no real money</div>
                            </div>
                        </div>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
}

// ── coach bar: what you still need before you can declare ───────
export function CoachBar({ groups, progress }) {
    if (!groups || !groups.length) return null;
    const { pure, seqs, loose } = progress;
    const ready = pure >= 1 && seqs >= 2 && loose <= 1;
    const chip = (ok, text) => (
        <span className={`inline-flex items-center gap-0.5 px-1.5 py-[1px] rounded-full text-[10px] font-black whitespace-nowrap ${ok ? 'bg-emerald-400/90 text-emerald-950' : 'bg-black/45 text-white/75 border border-white/15'}`}>
            {ok ? '✓ ' : 'Need '}{text}
        </span>
    );
    if (ready) {
        return <span className="rummy-glowb inline-flex px-2.5 py-[2px] rounded-full text-[11px] font-black bg-gradient-to-b from-amber-200 to-amber-400 text-amber-950">Ready to declare! Discard your last card with Declare</span>;
    }
    return (
        <span className="inline-flex items-center gap-1">
            {chip(pure >= 1, 'Pure sequence')}
            {chip(seqs >= 2, '2nd sequence')}
            <span className="text-[10px] font-bold text-white/70 whitespace-nowrap">{loose} loose</span>
        </span>
    );
}
