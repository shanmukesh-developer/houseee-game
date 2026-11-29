import React from 'react';
import { rankLabel, isRed } from './engine';

// Card art drawn in SVG (viewBox 100 x 140). Shared gradients live in <CardDefs/>.
const SERIF = "Georgia, 'Times New Roman', 'Noto Serif', serif";

const SUIT_PATH = {
    H: <path d="M12 21.4C5.2 16.1 1.6 12.4 1.6 8 1.6 4.8 4.1 2.4 7.2 2.4c2 0 3.8 1.1 4.8 2.8 1-1.7 2.8-2.8 4.8-2.8 3.1 0 5.6 2.4 5.6 5.6 0 4.4-3.6 8.1-10.4 13.4z" />,
    D: <path d="M12 1.6c2.6 3.9 5.6 7.4 9 10.4-3.4 3-6.4 6.5-9 10.4-2.6-3.9-5.6-7.4-9-10.4 3.4-3 6.4-6.5 9-10.4z" />,
    S: <path d="M12 1.8C9.2 5.6 2.6 9.4 2.6 14.2c0 2.8 2.2 4.8 4.8 4.8 1.6 0 2.9-.6 3.7-1.7-.2 2-1 3.6-2.6 4.9h7c-1.6-1.3-2.4-2.9-2.6-4.9.8 1.1 2.1 1.7 3.7 1.7 2.6 0 4.8-2 4.8-4.8 0-4.8-6.6-8.6-9.4-12.4z" />,
    C: (
        <g>
            <circle cx="12" cy="7" r="4.7" />
            <circle cx="6.6" cy="14" r="4.7" />
            <circle cx="17.4" cy="14" r="4.7" />
            <circle cx="12" cy="12.4" r="2.6" />
            <path d="M10.7 12h2.6l.5 5.6c.3 2 1.2 3.4 2.6 4.6H7.6c1.4-1.2 2.3-2.6 2.6-4.6z" />
        </g>
    ),
};

export function SuitShape({ s, x, y, size, fill }) {
    return <g transform={`translate(${x} ${y}) scale(${size / 24})`} fill={fill}>{SUIT_PATH[s]}</g>;
}

export function CardDefs() {
    return (
        <svg width="0" height="0" aria-hidden="true" style={{ position: 'absolute', width: 0, height: 0, overflow: 'hidden' }}>
            <defs>
                <linearGradient id="rmy-face" x1="0" y1="0" x2="0.4" y2="1">
                    <stop offset="0" stopColor="#ffffff" />
                    <stop offset="1" stopColor="#f1ebdd" />
                </linearGradient>
                <radialGradient id="rmy-gold" cx="35%" cy="30%" r="80%">
                    <stop offset="0" stopColor="#fff5c2" />
                    <stop offset="0.5" stopColor="#f0c23a" />
                    <stop offset="1" stopColor="#a86c00" />
                </radialGradient>
                <linearGradient id="rmy-back" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0" stopColor="#b3173f" />
                    <stop offset="1" stopColor="#4a0418" />
                </linearGradient>
                <pattern id="rmy-lattice" width="12" height="12" patternUnits="userSpaceOnUse">
                    <rect width="12" height="12" fill="#7d0f2f" />
                    <path d="M6 0 L12 6 L6 12 L0 6 Z" fill="none" stroke="#f3d9a4" strokeOpacity="0.35" strokeWidth="1" />
                    <circle cx="6" cy="6" r="1.2" fill="#f3d9a4" fillOpacity="0.5" />
                </pattern>
                <radialGradient id="rmy-medal-r" cx="40%" cy="35%" r="75%">
                    <stop offset="0" stopColor="#fff4f2" />
                    <stop offset="1" stopColor="#f6b9b9" />
                </radialGradient>
                <radialGradient id="rmy-medal-b" cx="40%" cy="35%" r="75%">
                    <stop offset="0" stopColor="#f4f7ff" />
                    <stop offset="1" stopColor="#b8c5e6" />
                </radialGradient>
                <linearGradient id="rmy-sheen" x1="0" y1="0" x2="0.9" y2="0.9">
                    <stop offset="0" stopColor="#ffffff" stopOpacity="0.9" />
                    <stop offset="0.35" stopColor="#ffffff" stopOpacity="0" />
                    <stop offset="1" stopColor="#d8cdb6" stopOpacity="0.35" />
                </linearGradient>
                <linearGradient id="rmy-jk" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0" stopColor="#7c3aed" />
                    <stop offset="1" stopColor="#db2777" />
                </linearGradient>
            </defs>
        </svg>
    );
}

function FaceEmblem({ r, s, col }) {
    const cx = 57, cy = 70;
    const red = isRed(s);
    let art;
    if (r === 13) {
        art = (
            <g>
                <polygon points={`${cx - 14},${cy + 6} ${cx - 15},${cy - 9} ${cx - 7},${cy - 1} ${cx},${cy - 14} ${cx + 7},${cy - 1} ${cx + 15},${cy - 9} ${cx + 14},${cy + 6}`}
                    fill="url(#rmy-gold)" stroke={col} strokeWidth="1.4" strokeLinejoin="round" />
                <rect x={cx - 14.5} y={cy + 5} width="29" height="7" rx="2" fill={col} />
                {[[cx - 15, cy - 9], [cx, cy - 14], [cx + 15, cy - 9]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r="2.4" fill={col} />)}
                <circle cx={cx} cy={cy + 8.5} r="1.8" fill="#f0c23a" />
            </g>
        );
    } else if (r === 12) {
        art = (
            <g>
                {[0, 1, 2, 3, 4].map((i) => {
                    const a = (i * 72 - 90) * (Math.PI / 180);
                    return <circle key={i} cx={cx + Math.cos(a) * 7.5} cy={cy - 2 + Math.sin(a) * 7.5} r="6.6" fill={col} opacity="0.9" />;
                })}
                <circle cx={cx} cy={cy - 2} r="5.2" fill="url(#rmy-gold)" stroke={col} strokeWidth="0.8" />
                <path d={`M${cx} ${cy + 8} Q${cx - 2} ${cy + 14} ${cx} ${cy + 17}`} stroke={col} strokeWidth="1.6" fill="none" />
                <path d={`M${cx} ${cy + 13} q-6 -1 -8 -5 q6 0 8 5z`} fill={col} opacity="0.8" />
            </g>
        );
    } else {
        art = (
            <g>
                <path d={`M${cx - 12} ${cy - 14} H${cx + 12} V${cy} Q${cx + 12} ${cy + 10} ${cx} ${cy + 15} Q${cx - 12} ${cy + 10} ${cx - 12} ${cy} Z`}
                    fill="url(#rmy-gold)" stroke={col} strokeWidth="1.5" />
                <path d={`M${cx - 12} ${cy - 6} L${cx + 4} ${cy - 14} H${cx + 12} L${cx - 12} ${cy + 2} Z`} fill={col} opacity="0.85" />
                <SuitShape s={s} x={cx - 4} y={cy - 2} size={11} fill={col} />
            </g>
        );
    }
    return (
        <g>
            <circle cx={cx} cy={cy} r="23" fill={red ? 'url(#rmy-medal-r)' : 'url(#rmy-medal-b)'} stroke={col} strokeWidth="1.8" />
            <circle cx={cx} cy={cy} r="19.5" fill="none" stroke="#c99a1e" strokeWidth="1" strokeDasharray="2 2.2" />
            {art}
        </g>
    );
}

function JokerFace({ w, h }) {
    const cx = 58;
    return (
        <svg width={w} height={h} viewBox="0 0 100 140" style={{ display: 'block' }}>
            <rect x="1" y="1" width="98" height="138" rx="10" fill="url(#rmy-face)" stroke="#c9c0ae" strokeWidth="1.5" />
            <rect x="5" y="5" width="90" height="130" rx="7" fill="url(#rmy-jk)" opacity="0.12" />
            {'JOKER'.split('').map((ch, i) => (
                <text key={i} x="13" y={23 + i * 14} fontSize="14" fontWeight="900" textAnchor="middle" fill={i % 2 ? '#db2777' : '#6d28d9'} fontFamily={SERIF}>{ch}</text>
            ))}
            {/* jester cap */}
            <path d={`M${cx - 15} 74 Q${cx - 18} 58 ${cx - 26} 50 Q${cx - 12} 54 ${cx - 6} 70 Z`} fill="#e11d48" stroke="#5b0f2a" strokeWidth="1" />
            <path d={`M${cx - 8} 72 Q${cx - 4} 52 ${cx} 36 Q${cx + 4} 52 ${cx + 8} 72 Z`} fill="#f59e0b" stroke="#7a4500" strokeWidth="1" />
            <path d={`M${cx + 6} 70 Q${cx + 12} 54 ${cx + 26} 50 Q${cx + 18} 58 ${cx + 15} 74 Z`} fill="#2563eb" stroke="#10275e" strokeWidth="1" />
            {[[cx - 26, 50], [cx, 36], [cx + 26, 50]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r="3.4" fill="url(#rmy-gold)" stroke="#7a4500" strokeWidth="0.8" />)}
            <rect x={cx - 17} y="71" width="34" height="7" rx="3" fill="#6d28d9" />
            {/* face */}
            <circle cx={cx} cy="89" r="12" fill="#ffe1c4" stroke="#9a5b2c" strokeWidth="1" />
            <circle cx={cx - 4.5} cy="87" r="1.6" fill="#2b1a10" />
            <circle cx={cx + 4.5} cy="87" r="1.6" fill="#2b1a10" />
            <path d={`M${cx - 5} 92.5 Q${cx} 97.5 ${cx + 5} 92.5`} stroke="#b42318" strokeWidth="1.6" fill="none" strokeLinecap="round" />
            <circle cx={cx - 7.5} cy="92" r="1.8" fill="#f9a8b8" opacity="0.8" />
            <circle cx={cx + 7.5} cy="92" r="1.8" fill="#f9a8b8" opacity="0.8" />
            {/* collar */}
            <path d={`M${cx - 18} 100 L${cx - 12} 108 L${cx - 6} 101 L${cx} 109 L${cx + 6} 101 L${cx + 12} 108 L${cx + 18} 100 L${cx + 14} 112 H${cx - 14} Z`} fill="url(#rmy-jk)" stroke="#3b0764" strokeWidth="0.8" />
            {/* star corner */}
            <path d="M86 116 l2.6 5.4 5.9.8-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z" fill="url(#rmy-gold)" stroke="#7a4500" strokeWidth="0.6" />
        </svg>
    );
}

export const CardBack = React.memo(function CardBack({ w = 50 }) {
    const h = Math.round(w * 1.4);
    return (
        <svg width={w} height={h} viewBox="0 0 100 140" style={{ display: 'block' }}>
            <rect x="1" y="1" width="98" height="138" rx="10" fill="url(#rmy-back)" stroke="#2a0612" strokeWidth="1.5" />
            <rect x="7.5" y="7.5" width="85" height="125" rx="6" fill="url(#rmy-lattice)" stroke="#f3d9a4" strokeWidth="2.4" />
            <circle cx="50" cy="70" r="18" fill="#5b0a22" stroke="#f3d9a4" strokeWidth="2" />
            <circle cx="50" cy="70" r="14" fill="none" stroke="#f3d9a4" strokeOpacity="0.5" strokeWidth="1" strokeDasharray="2 2" />
            <text x="50" y="76" textAnchor="middle" fontSize="16" fontWeight="900" fill="#f3d9a4" fontFamily={SERIF}>SV</text>
            <ellipse cx="32" cy="24" rx="28" ry="10" fill="#fff" opacity="0.12" transform="rotate(-22 32 24)" />
        </svg>
    );
});

function BountyBadge() {
    return (
        <g>
            <rect x="3.5" y="3.5" width="93" height="133" rx="8" fill="none" stroke="#f59e0b" strokeWidth="3.2" />
            <circle cx="80" cy="19" r="13" fill="url(#rmy-gold)" stroke="#8a5a00" strokeWidth="1.4" />
            <path d="M80 9.5l2.9 6 6.5.9-4.7 4.5 1.1 6.4-5.8-3.1-5.8 3.1 1.1-6.4-4.7-4.5 6.5-.9z" fill="#fffbe8" stroke="#8a5a00" strokeWidth="0.8" />
        </g>
    );
}

export const PlayingCard = React.memo(function PlayingCard({ card, wr, w = 50, bounty = false }) {
    const h = Math.round(w * 1.4);
    if (!card) return <CardBack w={w} />;
    if (card.joker) return <JokerFace w={w} h={h} />;
    const col = isRed(card.s) ? '#d3263b' : '#161a24';
    const lab = rankLabel(card.r);
    const wild = card.r === wr;
    const corner = (
        <g>
            <text x={lab.length > 1 ? 3 : 7} y="29" fontSize={lab.length > 1 ? 26 : 29} fontWeight="800" fill={col} fontFamily={SERIF}
                letterSpacing={lab.length > 1 ? -2.5 : 0}>{lab}</text>
            <SuitShape s={card.s} x={5.5} y={34} size={19} fill={col} />
        </g>
    );
    let center;
    if (card.r >= 11) center = <FaceEmblem r={card.r} s={card.s} col={col} />;
    else if (card.r === 1) center = (
        <g>
            <circle cx="57" cy="70" r="25" fill="none" stroke={col} strokeOpacity="0.22" strokeWidth="1.5" />
            <SuitShape s={card.s} x={57 - 22} y={70 - 22} size={44} fill={col} />
        </g>
    );
    else center = <SuitShape s={card.s} x={57 - 20} y={69 - 20} size={40} fill={col} />;
    return (
        <svg width={w} height={h} viewBox="0 0 100 140" style={{ display: 'block' }}>
            <rect x="1" y="1" width="98" height="138" rx="10" fill="url(#rmy-face)" stroke="#c9c0ae" strokeWidth="1.5" />
            <rect x="1.5" y="1.5" width="97" height="137" rx="9.5" fill="url(#rmy-sheen)" opacity="0.5" />
            {wild && <rect x="4.5" y="4.5" width="91" height="131" rx="7.5" fill="none" stroke="#e0a91b" strokeWidth="2.4" />}
            {corner}
            <g transform="rotate(180 50 70)">{corner}</g>
            {center}
            {wild && (
                <g>
                    <circle cx="16" cy="70" r="10.5" fill="url(#rmy-gold)" stroke="#8a5a00" strokeWidth="1.2" />
                    <text x="16" y="75.5" textAnchor="middle" fontSize="15" fontWeight="900" fill="#4a2a00" fontFamily={SERIF}>J</text>
                </g>
            )}
            {bounty && <BountyBadge />}
        </svg>
    );
});
