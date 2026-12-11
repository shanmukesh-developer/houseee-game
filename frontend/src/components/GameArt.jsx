import { renderToStaticMarkup } from 'react-dom/server';
import React, { useId } from 'react';

// Hand-built SVG cover art for each game. Scales to any card size.
// Every piece shares: a deep gradient backdrop, a soft spotlight, and a glossy hero object.

const Ball = ({ cx, cy, r, color, label, id }) => (
    <g>
        <circle cx={cx} cy={cy + r * 0.18} r={r} fill="#000" opacity="0.25" />
        <circle cx={cx} cy={cy} r={r} fill={`url(#${id}-ball-${color.replace('#', '')})`} />
        <circle cx={cx} cy={cy} r={r * 0.62} fill="#fff" />
        <text x={cx} y={cy + r * 0.26} textAnchor="middle" fontSize={r * 0.78} fontWeight="900" fill="#0f172a" fontFamily="Outfit, sans-serif">{label}</text>
        <ellipse cx={cx - r * 0.35} cy={cy - r * 0.45} rx={r * 0.35} ry={r * 0.18} fill="#fff" opacity="0.55" transform={`rotate(-30 ${cx - r * 0.35} ${cy - r * 0.45})`} />
    </g>
);

const BallGrad = ({ id, color }) => (
    <radialGradient id={`${id}-ball-${color.replace('#', '')}`} cx="35%" cy="30%" r="75%">
        <stop offset="0%" stopColor="#fff" stopOpacity="0.9" />
        <stop offset="25%" stopColor={color} />
        <stop offset="100%" stopColor="#000" stopOpacity="0.55" />
    </radialGradient>
);

const Die = ({ x, y, s, rot = 0, pips = [], face = '#fff' }) => (
    <g transform={`translate(${x} ${y}) rotate(${rot})`}>
        <rect x={-s / 2 + 3} y={-s / 2 + 5} width={s} height={s} rx={s * 0.22} fill="#000" opacity="0.3" />
        <rect x={-s / 2} y={-s / 2} width={s} height={s} rx={s * 0.22} fill={face} />
        <rect x={-s / 2} y={-s / 2} width={s} height={s * 0.45} rx={s * 0.22} fill="#fff" opacity="0.35" />
        {pips.map(([px, py], i) => <circle key={i} cx={px * s} cy={py * s} r={s * 0.09} fill="#0f172a" />)}
    </g>
);

const P = { one: [[0, 0]], two: [[-0.25, -0.25], [0.25, 0.25]], three: [[-0.25, -0.25], [0, 0], [0.25, 0.25]], four: [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]], five: [[-0.25, -0.25], [0.25, -0.25], [0, 0], [-0.25, 0.25], [0.25, 0.25]], six: [[-0.25, -0.27], [0.25, -0.27], [-0.25, 0], [0.25, 0], [-0.25, 0.27], [0.25, 0.27]] };

function Scene({ game, id }) {
    switch (game.key) {
        case 'houseee':
            return (
                <g>
                    {['#facc15', '#ef4444', '#3b82f6', '#22c55e', '#a855f7'].map(c => <BallGrad key={c} id={id} color={c} />)}
                    {/* ticket */}
                    <g transform="translate(28 70) rotate(-8)">
                        <rect x="3" y="5" width="120" height="52" rx="6" fill="#000" opacity="0.3" />
                        <rect width="120" height="52" rx="6" fill="#fefce8" />
                        {[0, 1, 2].map(r => [0, 1, 2, 3, 4, 5, 6, 7, 8].map(c => (
                            <rect key={`${r}${c}`} x={5 + c * 12.4} y={5 + r * 15} width="11" height="13" rx="2"
                                fill={(r * 9 + c) % 3 === 0 ? '#22c55e' : (r + c) % 2 ? '#fde68a' : '#fff'} opacity={(r * 9 + c) % 3 === 0 ? 0.9 : 1} />
                        )))}
                    </g>
                    <Ball id={id} cx={150} cy={44} r={22} color="#facc15" label="90" />
                    <Ball id={id} cx={112} cy={30} r={15} color="#ef4444" label="7" />
                    <Ball id={id} cx={176} cy={92} r={14} color="#3b82f6" label="42" />
                    <Ball id={id} cx={44} cy={38} r={12} color="#a855f7" label="21" />
                </g>
            );
        case 'ludo': {
            const q = ['#ef4444', '#22c55e', '#eab308', '#3b82f6'];
            return (
                <g transform="translate(100 72) rotate(-12) scale(0.95)">
                    <rect x="-52" y="-48" width="104" height="104" rx="10" fill="#000" opacity="0.35" />
                    <rect x="-54" y="-54" width="108" height="108" rx="10" fill="#f8fafc" />
                    {q.map((c, i) => (
                        <g key={c} transform={`rotate(${i * 90})`}>
                            <rect x="-52" y="-52" width="38" height="38" rx="6" fill={c} />
                            <circle cx="-33" cy="-33" r="11" fill="#fff" opacity="0.9" />
                            <circle cx="-33" cy="-33" r="6" fill={c} />
                            <polygon points="0,0 -14,-14 14,-14" fill={c} />
                        </g>
                    ))}
                    <g transform="translate(30 30) rotate(12)">
                        <ellipse cx="0" cy="16" rx="11" ry="4" fill="#000" opacity="0.3" />
                        <path d="M-9 14 Q0 -2 9 14 Z" fill="#7e22ce" />
                        <circle cx="0" cy="-2" r="8" fill="#a855f7" />
                        <circle cx="-3" cy="-5" r="2.5" fill="#fff" opacity="0.7" />
                    </g>
                </g>
            );
        }
        case 'snakesladders':
            return (
                <g>
                    <g transform="translate(100 72) rotate(-6)">
                        <rect x="-62" y="-50" width="124" height="104" rx="8" fill="#000" opacity="0.3" />
                        <rect x="-64" y="-54" width="128" height="104" rx="8" fill="#fef3c7" />
                        {[...Array(5)].map((_, r) => [...Array(6)].map((__, c) => (
                            <rect key={`${r}${c}`} x={-62 + c * 21} y={-52 + r * 20} width="20" height="19" rx="2" fill={(r + c) % 2 ? '#86efac' : '#fde68a'} />
                        )))}
                        {/* ladder */}
                        <g stroke="#92400e" strokeWidth="4" strokeLinecap="round">
                            <line x1="-40" y1="40" x2="-6" y2="-40" />
                            <line x1="-26" y1="44" x2="8" y2="-36" />
                            {[0, 1, 2, 3, 4].map(i => <line key={i} x1={-37 + i * 7} y1={32 - i * 17} x2={-23 + i * 7} y2={36 - i * 17} strokeWidth="3" />)}
                        </g>
                        {/* snake */}
                        <path d="M50 -42 C 20 -30, 60 -5, 25 8 S 30 40, 6 44" fill="none" stroke="#15803d" strokeWidth="11" strokeLinecap="round" />
                        <path d="M50 -42 C 20 -30, 60 -5, 25 8 S 30 40, 6 44" fill="none" stroke="#4ade80" strokeWidth="5" strokeLinecap="round" strokeDasharray="2 7" />
                        <circle cx="52" cy="-43" r="8" fill="#15803d" />
                        <circle cx="55" cy="-46" r="2" fill="#fff" /><circle cx="55.5" cy="-46" r="1" fill="#000" />
                        <path d="M58 -40 l6 2 m-6 -2 l5 4" stroke="#ef4444" strokeWidth="1.5" strokeLinecap="round" />
                    </g>
                    <Die x={164} y={104} s={26} rot={18} pips={P.five} />
                </g>
            );
        case 'tictactoe':
            return (
                <g transform="translate(100 72)">
                    <g stroke="#fff" strokeOpacity="0.35" strokeWidth="5" strokeLinecap="round">
                        <line x1="-18" y1="-52" x2="-18" y2="52" /><line x1="18" y1="-52" x2="18" y2="52" />
                        <line x1="-52" y1="-18" x2="52" y2="-18" /><line x1="-52" y1="18" x2="52" y2="18" />
                    </g>
                    {[[-36, -36], [0, 0], [36, 36]].map(([x, y], i) => (
                        <g key={i} transform={`translate(${x} ${y})`} stroke="#38bdf8" strokeWidth="8" strokeLinecap="round" filter={`url(#${id}-glow)`}>
                            <line x1="-10" y1="-10" x2="10" y2="10" /><line x1="10" y1="-10" x2="-10" y2="10" />
                        </g>
                    ))}
                    {[[36, -36], [-36, 36]].map(([x, y], i) => (
                        <circle key={i} cx={x} cy={y} r="11" fill="none" stroke="#f472b6" strokeWidth="7" filter={`url(#${id}-glow)`} />
                    ))}
                    <line x1="-48" y1="-48" x2="48" y2="48" stroke="#fde047" strokeWidth="4" strokeLinecap="round" opacity="0.9" />
                </g>
            );
        case 'sos':
            return (
                <g transform="translate(100 76)" fontFamily="Outfit, sans-serif" fontWeight="900" textAnchor="middle">
                    {[['S', -54, '#fde047', -10], ['O', 0, '#fff', 0], ['S', 54, '#fde047', 10]].map(([ch, x, c, r], i) => (
                        <g key={i} transform={`translate(${x} 0) rotate(${r})`}>
                            <rect x="-24" y="-28" width="48" height="56" rx="10" fill="#000" opacity="0.3" transform="translate(3 5)" />
                            <rect x="-24" y="-28" width="48" height="56" rx="10" fill={i === 1 ? '#7f1d1d' : '#991b1b'} stroke="#fca5a5" strokeOpacity="0.4" />
                            <text y="16" fontSize="44" fill={c}>{ch}</text>
                        </g>
                    ))}
                    <line x1="-70" y1="40" x2="70" y2="40" stroke="#fde047" strokeWidth="4" strokeLinecap="round" />
                </g>
            );
        case 'blockblast': {
            const cells = [[0, 0, '#f97316'], [1, 0, '#f97316'], [2, 0, '#f97316'], [2, 1, '#f97316'], [0, 2, '#22d3ee'], [0, 3, '#22d3ee'], [1, 3, '#22d3ee'], [3, 2, '#a3e635'], [4, 2, '#a3e635'], [3, 3, '#a3e635'], [4, 3, '#a3e635'], [4, 0, '#e879f9'], [4, 1, '#e879f9'], [2, 3, '#facc15']];
            return (
                <g transform="translate(58 34)">
                    <rect x="-4" y="-4" width="92" height="76" rx="8" fill="#000" opacity="0.3" />
                    {[...Array(4)].map((_, r) => [...Array(5)].map((__, c) => <rect key={`${r}${c}`} x={c * 17} y={r * 17} width="15" height="15" rx="3" fill="#fff" opacity="0.06" />))}
                    {cells.map(([c, r, col], i) => (
                        <g key={i}>
                            <rect x={c * 17} y={r * 17} width="15" height="15" rx="3" fill={col} />
                            <rect x={c * 17 + 2} y={r * 17 + 2} width="11" height="5" rx="2" fill="#fff" opacity="0.45" />
                        </g>
                    ))}
                    <g transform="translate(104 58) rotate(14)">
                        {[[0, 0], [17, 0], [0, 17]].map(([x, y], i) => (
                            <g key={i}><rect x={x} y={y} width="15" height="15" rx="3" fill="#fb7185" /><rect x={x + 2} y={y + 2} width="11" height="5" rx="2" fill="#fff" opacity="0.45" /></g>
                        ))}
                    </g>
                    {[[-10, 30], [96, 4], [40, 82]].map(([x, y], i) => <path key={i} d={`M${x} ${y} l3 -8 l3 8 l8 3 l-8 3 l-3 8 l-3 -8 l-8 -3 z`} fill="#fde047" />)}
                </g>
            );
        }
        case 'territorywar': {
            const cols = ['#ef4444', '#3b82f6', '#22c55e', '#eab308'];
            return (
                <g transform="translate(100 74) skewX(-18) scale(1,0.72)">
                    {[...Array(7)].map((_, r) => [...Array(9)].map((__, c) => {
                        const k = (Math.floor(c / 3) + Math.floor(r / 3) * 2 + (c * r) % 2) % 4;
                        return <rect key={`${r}${c}`} x={-80 + c * 18} y={-62 + r * 18} width="16" height="16" rx="3" fill={cols[k]} opacity={0.55 + ((c + r) % 3) * 0.15} />;
                    }))}
                    <rect x={-80 + 4 * 18} y={-62 + 3 * 18} width="16" height="16" rx="3" fill="#fff" />
                </g>
            );
        }
        case 'agargame':
            return (
                <g>
                    {[...Array(26)].map((_, i) => <circle key={i} cx={(i * 53) % 200} cy={(i * 37) % 140} r={2 + (i % 3)} fill={['#facc15', '#22d3ee', '#a3e635', '#f472b6'][i % 4]} opacity="0.8" />)}
                    <circle cx="86" cy="72" r="40" fill="#ec4899" stroke="#fbcfe8" strokeWidth="4" />
                    <circle cx="72" cy="56" r="12" fill="#fff" opacity="0.25" />
                    <text x="86" y="78" textAnchor="middle" fontSize="15" fontWeight="800" fill="#fff" fontFamily="Outfit, sans-serif">YOU</text>
                    <circle cx="156" cy="44" r="18" fill="#22d3ee" stroke="#cffafe" strokeWidth="3" />
                    <circle cx="160" cy="108" r="11" fill="#a3e635" stroke="#ecfccb" strokeWidth="3" />
                </g>
            );
        case 'battleroyale':
            return (
                <g>
                    <circle cx="100" cy="72" r="60" fill="none" stroke="#fb923c" strokeWidth="3" strokeDasharray="6 6" opacity="0.8" />
                    <circle cx="100" cy="72" r="34" fill="#fb923c" opacity="0.12" />
                    <g transform="translate(100 72)" stroke="#fff" strokeWidth="3" strokeLinecap="round" fill="none">
                        <circle r="20" /><line x1="0" y1="-30" x2="0" y2="-12" /><line x1="0" y1="12" x2="0" y2="30" /><line x1="-30" y1="0" x2="-12" y2="0" /><line x1="12" y1="0" x2="30" y2="0" />
                    </g>
                    <circle cx="100" cy="72" r="4" fill="#ef4444" />
                    {[[44, 40], [160, 52], [62, 112], [150, 112]].map(([x, y], i) => (
                        <g key={i}><circle cx={x} cy={y} r="8" fill={['#22d3ee', '#a3e635', '#f472b6', '#facc15'][i]} /><circle cx={x - 2} cy={y - 3} r="2.5" fill="#fff" opacity="0.7" /></g>
                    ))}
                </g>
            );
        case 'bombergrid':
            return (
                <g>
                    {[...Array(5)].map((_, r) => [...Array(8)].map((__, c) => (
                        (r % 2 === 1 && c % 2 === 1) ? <rect key={`${r}${c}`} x={22 + c * 20} y={20 + r * 22} width="18" height="20" rx="3" fill="#475569" /> : null
                    )))}
                    <g transform="translate(96 76)">
                        <circle r="34" fill="#fde047" opacity="0.25" />
                        <circle r="22" fill="#111827" />
                        <circle cx="-7" cy="-8" r="6" fill="#fff" opacity="0.35" />
                        <rect x="10" y="-28" width="9" height="10" rx="2" fill="#6b7280" transform="rotate(35)" />
                        <path d="M18 -26 q8 -10 2 -18" stroke="#fbbf24" strokeWidth="2.5" fill="none" />
                        <path d="M20 -46 l3 -6 l2 6 l6 1 l-6 2 l-1 6 l-3 -5 l-6 0 z" fill="#fde047" />
                    </g>
                    {[[150, 46], [44, 110]].map(([x, y], i) => <path key={i} d={`M${x} ${y} l6 -14 l6 14 l14 6 l-14 6 l-6 14 l-6 -14 l-14 -6 z`} fill="#f97316" opacity="0.9" />)}
                </g>
            );
        case 'coredefense':
            return (
                <g>
                    <circle cx="100" cy="74" r="46" fill="none" stroke="#a5b4fc" strokeWidth="2" opacity="0.5" />
                    <polygon points="100,44 126,59 126,89 100,104 74,89 74,59" fill="#4338ca" stroke="#c7d2fe" strokeWidth="3" />
                    <circle cx="100" cy="74" r="13" fill="#e0e7ff" filter={`url(#${id}-glow)`} />
                    {[[30, 30], [170, 36], [26, 112], [176, 110], [100, 14]].map(([x, y], i) => (
                        <g key={i}>
                            <line x1={x} y1={y} x2={100 + (x - 100) * 0.55} y2={74 + (y - 74) * 0.55} stroke="#f87171" strokeWidth="1.5" strokeDasharray="3 3" />
                            <polygon points={`${x},${y - 8} ${x + 7},${y + 5} ${x - 7},${y + 5}`} fill="#ef4444" />
                        </g>
                    ))}
                </g>
            );
        case 'cararena':
            return (
                <g>
                    <ellipse cx="100" cy="78" rx="86" ry="46" fill="none" stroke="#fff" strokeOpacity="0.25" strokeWidth="14" />
                    <ellipse cx="100" cy="78" rx="86" ry="46" fill="none" stroke="#fde047" strokeWidth="2" strokeDasharray="8 8" />
                    <g transform="translate(96 70) rotate(-14)">
                        <rect x="-30" y="-13" width="64" height="30" rx="8" fill="#000" opacity="0.3" transform="translate(3 6)" />
                        <rect x="-30" y="-14" width="62" height="28" rx="9" fill="#eab308" />
                        <rect x="-8" y="-11" width="22" height="22" rx="5" fill="#1e293b" />
                        <rect x="-6" y="-9" width="9" height="18" rx="3" fill="#7dd3fc" opacity="0.8" />
                        <rect x="20" y="-12" width="9" height="5" rx="2" fill="#fef9c3" />
                        <rect x="20" y="7" width="9" height="5" rx="2" fill="#fef9c3" />
                        {[[-20, -17], [16, -17], [-20, 13], [16, 13]].map(([x, y], i) => <rect key={i} x={x} y={y} width="12" height="5" rx="2" fill="#111827" />)}
                        <path d="M-46 -6 h-14 M-44 4 h-20 M-46 12 h-10" stroke="#fff" strokeOpacity="0.6" strokeWidth="2.5" strokeLinecap="round" />
                    </g>
                    {[[154, 44], [46, 104]].map(([x, y], i) => (
                        <g key={i}><circle cx={x} cy={y} r="8" fill="#facc15" stroke="#fef08a" strokeWidth="2" /><text x={x} y={y + 3.5} textAnchor="middle" fontSize="10" fontWeight="900" fill="#854d0e">₹</text></g>
                    ))}
                </g>
            );
        case 'bubbleshooter': {
            const cols = ['#ff4d6d', '#ffb703', '#2ec4b6', '#3a86ff', '#9b5de5'];
            return (
                <g>
                    {[0, 1, 2].map(r => [...Array(r % 2 ? 7 : 8)].map((_, c) => {
                        const x = 22 + c * 22 + (r % 2 ? 11 : 0), y = 18 + r * 19;
                        const col = cols[(r * 3 + c * 2) % cols.length];
                        return (
                            <g key={`${r}${c}`}>
                                <circle cx={x} cy={y} r="10.5" fill={col} />
                                <circle cx={x} cy={y} r="10.5" fill={`url(#${id}-spot)`} />
                                <ellipse cx={x - 3.5} cy={y - 4} rx="3.6" ry="2" fill="#fff" opacity="0.6" transform={`rotate(-30 ${x - 3.5} ${y - 4})`} />
                            </g>
                        );
                    }))}
                    <g fill="#fff" opacity="0.8">{[0, 1, 2, 3, 4, 5].map(i => <circle key={i} cx={100 - i * 6} cy={120 - i * 9} r={2.2 - i * 0.25} />)}</g>
                    <circle cx="100" cy="128" r="14" fill="#06d6a0" />
                    <ellipse cx="95" cy="122" rx="5" ry="2.8" fill="#fff" opacity="0.6" transform="rotate(-30 95 122)" />
                </g>
            );
        }
        case 'sweetmatch': {
            const cs = [['#ff3b5c', '#ff9aae'], ['#ffd000', '#fff09a'], ['#2f80ff', '#9cc3ff'], ['#22c55e', '#9df5b8'], ['#a855f7', '#dcb8ff'], ['#ff8a00', '#ffc680']];
            return (
                <g>
                    <rect x="40" y="16" width="120" height="110" rx="14" fill="#fff" opacity="0.14" />
                    {[0, 1, 2, 3].map(r => [0, 1, 2, 3, 4].map(c => {
                        const [b, l] = cs[(r * 2 + c * 3) % cs.length];
                        const x = 52 + c * 24, y = 28 + r * 24;
                        return (
                            <g key={`${r}${c}`}>
                                <circle cx={x + 1} cy={y + 2} r="10" fill="#000" opacity="0.2" />
                                <circle cx={x} cy={y} r="10" fill={b} />
                                <circle cx={x} cy={y - 2} r="7" fill={l} opacity="0.5" />
                                <ellipse cx={x - 3} cy={y - 4} rx="3.6" ry="1.8" fill="#fff" opacity="0.7" transform={`rotate(-25 ${x - 3} ${y - 4})`} />
                            </g>
                        );
                    }))}
                    <path d="M150 20 l4 -9 l4 9 l9 4 l-9 4 l-4 9 l-4 -9 l-9 -4 z" fill="#fde047" />
                    <path d="M34 110 l3 -7 l3 7 l7 3 l-7 3 l-3 7 l-3 -7 l-7 -3 z" fill="#fff" opacity="0.8" />
                </g>
            );
        }
        case 'rummy': {
            const card = (x, y, rot, rank, suit, red) => (
                <g transform={`translate(${x} ${y}) rotate(${rot})`}>
                    <rect x="-17" y="-24" width="34" height="48" rx="4" fill="#000" opacity="0.3" transform="translate(2 3)" />
                    <rect x="-17" y="-24" width="34" height="48" rx="4" fill="#fffdf7" stroke="#d6d3d1" strokeWidth="0.8" />
                    <text x="-12" y="-12" fontSize="9" fontWeight="900" fill={red ? '#dc2626' : '#111827'} fontFamily="Outfit, sans-serif">{rank}</text>
                    <text x="0" y="9" textAnchor="middle" fontSize="20" fill={red ? '#dc2626' : '#111827'}>{suit}</text>
                </g>
            );
            return (
                <g>
                    <ellipse cx="100" cy="78" rx="92" ry="54" fill="#065f46" stroke="#a16207" strokeWidth="5" />
                    <ellipse cx="100" cy="78" rx="80" ry="44" fill="none" stroke="#fff" strokeOpacity="0.08" strokeWidth="2" />
                    {card(62, 80, -22, 'A', '♠', false)}
                    {card(84, 72, -8, 'K', '♥', true)}
                    {card(106, 70, 6, 'Q', '♦', true)}
                    {card(128, 76, 20, 'J', '♣', false)}
                    <g transform="translate(150 46)"><circle r="11" fill="#facc15" stroke="#fde68a" strokeWidth="2" /><circle r="6.5" fill="none" stroke="#a16207" strokeWidth="1.5" strokeDasharray="2 2" /></g>
                    <g transform="translate(160 58)"><circle r="9" fill="#ef4444" stroke="#fecaca" strokeWidth="2" /></g>
                </g>
            );
        }
        case 'snake': {
            // glossy neon snake chasing a gem on a dark grid
            const pts = [[30, 104], [52, 104], [70, 98], [82, 84], [86, 66], [98, 54], [118, 52], [136, 58]];
            return (
                <g>
                    <defs>
                        <linearGradient id={`${id}-snk`} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#065f46" /><stop offset="1" stopColor="#4ade80" /></linearGradient>
                        <radialGradient id={`${id}-gem`} cx="35%" cy="30%" r="70%"><stop offset="0" stopColor="#fff" /><stop offset="0.35" stopColor="#fb7185" /><stop offset="1" stopColor="#9f1239" /></radialGradient>
                    </defs>
                    <rect x="14" y="10" width="172" height="120" rx="14" fill="#04140f" opacity="0.55" />
                    <g stroke="#34d399" strokeOpacity="0.12">
                        {[...Array(13)].map((_, i) => <line key={`v${i}`} x1={14 + i * 14} y1="10" x2={14 + i * 14} y2="130" />)}
                        {[...Array(9)].map((_, i) => <line key={`h${i}`} x1="14" y1={10 + i * 14} x2="186" y2={10 + i * 14} />)}
                    </g>
                    <path d={`M${pts.map(p => p.join(' ')).join(' L')}`} fill="none" stroke="#022c22" strokeWidth="17" strokeLinecap="round" strokeLinejoin="round" transform="translate(0 3)" opacity="0.6" />
                    <path d={`M${pts.map(p => p.join(' ')).join(' L')}`} fill="none" stroke={`url(#${id}-snk)`} strokeWidth="15" strokeLinecap="round" strokeLinejoin="round" />
                    <path d={`M${pts.map(p => p.join(' ')).join(' L')}`} fill="none" stroke="#bbf7d0" strokeOpacity="0.55" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" transform="translate(-1.5 -3)" />
                    {pts.slice(0, -1).map(([x, y], i) => <circle key={i} cx={x} cy={y} r="2.2" fill="#064e3b" opacity="0.45" />)}
                    <g transform="translate(140 58)">
                        <ellipse rx="12" ry="10" fill="#22c55e" stroke="#065f46" strokeWidth="1.5" />
                        <circle cx="3" cy="-4" r="3.4" fill="#fff" /><circle cx="4" cy="-4" r="1.7" fill="#052e16" />
                        <circle cx="3" cy="4" r="3.4" fill="#fff" /><circle cx="4" cy="4" r="1.7" fill="#052e16" />
                        <path d="M12 0 l7 -2 m-7 2 l7 2" stroke="#f43f5e" strokeWidth="1.6" strokeLinecap="round" />
                    </g>
                    <g transform="translate(168 30)" filter={`url(#${id}-glow)`}>
                        <circle r="13" fill="none" stroke="#fde047" strokeWidth="2" strokeDasharray="5 3" opacity="0.9" />
                        <path d="M0 -9 L8 0 L0 10 L-8 0 Z" fill={`url(#${id}-gem)`} stroke="#fff" strokeWidth="1" />
                    </g>
                </g>
            );
        }
        case 'dropball': {
            // a shiny ball plunging through gaps in glowing bars
            const bars = [[26, 0, 70, 120], [52, 0, 40, 98], [78, 0, 104, 156], [104, 0, 60, 110]];
            return (
                <g>
                    <defs>
                        <radialGradient id={`${id}-ball`} cx="35%" cy="30%" r="70%"><stop offset="0" stopColor="#fff" /><stop offset="0.3" stopColor="#fdba74" /><stop offset="1" stopColor="#c2410c" /></radialGradient>
                        <linearGradient id={`${id}-bar`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f0abfc" /><stop offset="1" stopColor="#7e22ce" /></linearGradient>
                        <linearGradient id={`${id}-trail`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fde68a" stopOpacity="0" /><stop offset="1" stopColor="#fde68a" stopOpacity="0.85" /></linearGradient>
                    </defs>
                    <path d="M20 6 l6 -6 l6 6 l6 -6 l6 6 l6 -6 l6 6 l6 -6 l6 6 l6 -6 l6 6 l6 -6 l6 6 l6 -6 l6 6 l6 -6 l6 6 l6 -6 l6 6 l6 -6 l6 6 l6 -6 l6 6 l6 -6 l6 6 l6 -6 l6 6 l6 -6 l6 6 z" fill="#f43f5e" opacity="0.85" />
                    {bars.map(([y, , gapA, gapB], i) => (
                        <g key={i} opacity={0.65 + i * 0.1}>
                            <rect x="8" y={y + 2} width={gapA - 8} height="9" rx="4.5" fill="#000" opacity="0.3" />
                            <rect x="8" y={y} width={gapA - 8} height="9" rx="4.5" fill={`url(#${id}-bar)`} />
                            <rect x={gapB} y={y + 2} width={192 - gapB} height="9" rx="4.5" fill="#000" opacity="0.3" />
                            <rect x={gapB} y={y} width={192 - gapB} height="9" rx="4.5" fill={`url(#${id}-bar)`} />
                            <rect x="10" y={y + 1.2} width={gapA - 12} height="2.4" rx="1.2" fill="#fff" opacity="0.5" />
                            <rect x={gapB + 2} y={y + 1.2} width={188 - gapB} height="2.4" rx="1.2" fill="#fff" opacity="0.5" />
                        </g>
                    ))}
                    <rect x="94" y="64" width="16" height="44" rx="8" fill={`url(#${id}-trail)`} />
                    <g filter={`url(#${id}-glow)`}><ellipse cx="102" cy="114" rx="10" ry="11.5" fill={`url(#${id}-ball)`} /></g>
                    <text x="128" y="96" fontSize="13" fontWeight="900" fill="#fde047" fontFamily="Outfit, sans-serif" transform="rotate(-8 128 96)">×3!</text>
                </g>
            );
        }
        case 'laneracer': {
            // perspective road, glossy car slipping past traffic
            const car = (x, y, s, body, dark) => (
                <g transform={`translate(${x} ${y}) scale(${s})`}>
                    <rect x="-13" y="20" width="26" height="5" rx="2.5" fill="#000" opacity="0.35" />
                    <rect x="-12" y="-22" width="24" height="44" rx="8" fill={body} stroke={dark} strokeWidth="1.5" />
                    <rect x="-9" y="-12" width="18" height="12" rx="3" fill="#0f172a" opacity="0.85" />
                    <rect x="-8" y="-11" width="7" height="4" rx="1.5" fill="#fff" opacity="0.35" />
                    <rect x="-9" y="6" width="18" height="8" rx="3" fill="#0f172a" opacity="0.7" />
                    <rect x="-11" y="-20" width="4" height="10" rx="2" fill="#fff" opacity="0.45" />
                    <rect x="-14" y="-16" width="3" height="8" rx="1.5" fill="#111827" /><rect x="11" y="-16" width="3" height="8" rx="1.5" fill="#111827" />
                    <rect x="-14" y="8" width="3" height="8" rx="1.5" fill="#111827" /><rect x="11" y="8" width="3" height="8" rx="1.5" fill="#111827" />
                </g>
            );
            return (
                <g>
                    <path d="M70 0 L130 0 L196 140 L4 140 Z" fill="#1f2937" />
                    <path d="M70 0 L130 0 L196 140 L4 140 Z" fill="#fff" opacity="0.04" />
                    <path d="M70 0 L76 0 L14 140 L4 140 Z" fill="#ef4444" opacity="0.8" />
                    <path d="M124 0 L130 0 L196 140 L186 140 Z" fill="#ef4444" opacity="0.8" />
                    {[0, 1, 2, 3, 4].map(i => (
                        <g key={i} fill="#fde68a" opacity="0.85">
                            <path d={`M${90 - i * 6.5} ${i * 30} l2.2 0 l-3 18 l-2.6 0 z`} />
                            <path d={`M${110 + i * 6.5} ${i * 30} l2.2 0 l3 18 l-2.6 0 z`} />
                        </g>
                    ))}
                    {car(84, 30, 0.55, '#38bdf8', '#0369a1')}
                    {car(124, 52, 0.7, '#facc15', '#a16207')}
                    {car(70, 104, 1.05, '#f43f5e', '#9f1239')}
                    <g stroke="#fff" strokeOpacity="0.55" strokeWidth="2" strokeLinecap="round">
                        <line x1="48" y1="92" x2="40" y2="122" /><line x1="96" y1="92" x2="104" y2="124" /><line x1="58" y1="88" x2="54" y2="104" />
                    </g>
                    <circle cx="70" cy="104" r="30" fill="none" stroke="#a5f3fc" strokeOpacity="0.35" strokeWidth="2" strokeDasharray="4 5" />
                </g>
            );
        }
        case 'spaceraid': {
            // nebula, ringed planet, sleek fighter blasting drones
            return (
                <g>
                    <defs>
                        <radialGradient id={`${id}-neb`} cx="30%" cy="40%" r="70%"><stop offset="0" stopColor="#c026d3" stopOpacity="0.55" /><stop offset="1" stopColor="#c026d3" stopOpacity="0" /></radialGradient>
                        <radialGradient id={`${id}-pl`} cx="35%" cy="30%" r="70%"><stop offset="0" stopColor="#fde68a" /><stop offset="0.5" stopColor="#f97316" /><stop offset="1" stopColor="#7c2d12" /></radialGradient>
                        <linearGradient id={`${id}-ship`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#e0f2fe" /><stop offset="0.5" stopColor="#38bdf8" /><stop offset="1" stopColor="#1e3a8a" /></linearGradient>
                    </defs>
                    <rect width="200" height="140" fill="#020617" opacity="0.55" />
                    <rect width="200" height="140" fill={`url(#${id}-neb)`} />
                    {[...Array(28)].map((_, i) => <circle key={i} cx={(i * 47) % 200} cy={(i * 29) % 140} r={i % 5 === 0 ? 1.4 : 0.8} fill="#fff" opacity={0.4 + (i % 3) * 0.2} />)}
                    <g transform="translate(160 34)">
                        <circle r="20" fill={`url(#${id}-pl)`} />
                        <ellipse rx="32" ry="7" fill="none" stroke="#fde68a" strokeOpacity="0.75" strokeWidth="2.5" transform="rotate(-18)" />
                    </g>
                    <g fill="#f472b6" filter={`url(#${id}-glow)`}>
                        <rect x="92" y="77" width="18" height="3" rx="1.5" /><rect x="120" y="77" width="18" height="3" rx="1.5" />
                    </g>
                    <g transform="translate(58 78)">
                        <path d="M-30 0 l-10 -4 l4 4 l-4 4 z" fill="#fb923c" filter={`url(#${id}-glow)`} />
                        <path d="M-28 -9 L14 -4 L30 0 L14 4 L-28 9 L-22 0 Z" fill={`url(#${id}-ship)`} stroke="#0c4a6e" strokeWidth="1.2" />
                        <path d="M-14 -9 L-4 -20 L4 -20 L0 -6 Z" fill="#0ea5e9" stroke="#0c4a6e" strokeWidth="1" />
                        <path d="M-14 9 L-4 20 L4 20 L0 6 Z" fill="#0ea5e9" stroke="#0c4a6e" strokeWidth="1" />
                        <ellipse cx="6" cy="-1" rx="7" ry="3" fill="#0f172a" /><ellipse cx="4" cy="-2" rx="3" ry="1.2" fill="#fff" opacity="0.6" />
                    </g>
                    {[[150, 82], [172, 104], [140, 112]].map(([x, y], i) => (
                        <g key={i} transform={`translate(${x} ${y})`}>
                            <circle r="8" fill="#84cc16" stroke="#365314" strokeWidth="1.5" />
                            <circle r="3" fill="#fef08a" />
                            <path d="M-11 0 h-4 M11 0 h4" stroke="#84cc16" strokeWidth="2" />
                        </g>
                    ))}
                    <g transform="translate(150 82)" opacity="0.9"><circle r="13" fill="none" stroke="#fde047" strokeWidth="2" /><circle r="18" fill="none" stroke="#fde047" strokeOpacity="0.4" strokeWidth="1.5" /></g>
                </g>
            );
        }
        case 'bricksmash': {
            const cols = ['#f43f5e', '#f97316', '#facc15', '#22c55e', '#3b82f6'];
            return (
                <g>
                    {cols.map((c, r) => [...Array(7)].map((_, i) => (r + i) % 6 === 5 ? null : (
                        <g key={`${r}${i}`}>
                            <rect x={16 + i * 24} y={14 + r * 11} width="22" height="9" rx="1.5" fill={c} />
                            <rect x={16 + i * 24} y={14 + r * 11} width="22" height="3" rx="1.5" fill="#fff" opacity="0.35" />
                        </g>
                    )))}
                    <circle cx="112" cy="96" r="5" fill="#fff" />
                    <path d="M112 96 L96 118" stroke="#fff" strokeOpacity="0.3" strokeWidth="2" strokeDasharray="3 3" />
                    <rect x="70" y="120" width="54" height="8" rx="4" fill="#e2e8f0" />
                    <rect x="70" y="120" width="54" height="3" rx="1.5" fill="#fff" />
                    <g transform="translate(160 92)"><rect x="-8" y="-5" width="16" height="10" rx="5" fill="#a855f7" /><text x="0" y="3" textAnchor="middle" fontSize="7" fontWeight="900" fill="#fff">L</text></g>
                </g>
            );
        }
        case 'blockdrop': {
            const cells = [[0, 9, '#22d3ee'], [1, 9, '#22d3ee'], [2, 9, '#22d3ee'], [3, 9, '#22d3ee'], [4, 9, '#facc15'], [5, 9, '#facc15'], [4, 8, '#facc15'], [5, 8, '#facc15'], [6, 9, '#a855f7'], [7, 9, '#a855f7'], [8, 9, '#a855f7'], [7, 8, '#a855f7'], [0, 8, '#f97316'], [0, 7, '#f97316'], [1, 8, '#f97316'], [8, 8, '#22c55e'], [8, 7, '#22c55e'], [9, 7, '#22c55e'], [9, 6, '#22c55e']];
            const S = 11;
            return (
                <g transform="translate(45 8)">
                    <rect x="-3" y="-2" width={10 * S + 6} height={10 * S + 6} rx="4" fill="#020617" opacity="0.6" />
                    {cells.map(([c, r, col], i) => (
                        <g key={i}><rect x={c * S} y={r * S} width={S - 1} height={S - 1} rx="1.5" fill={col} /><rect x={c * S} y={r * S} width={S - 1} height="3" rx="1" fill="#fff" opacity="0.4" /></g>
                    ))}
                    {[[3, 2], [4, 2], [5, 2], [4, 3]].map(([c, r], i) => <g key={`f${i}`}><rect x={c * S} y={r * S} width={S - 1} height={S - 1} rx="1.5" fill="#ef4444" /><rect x={c * S} y={r * S} width={S - 1} height="3" rx="1" fill="#fff" opacity="0.4" /></g>)}
                    {[[3, 6], [4, 6], [5, 6], [4, 7]].map(([c, r], i) => <rect key={`g${i}`} x={c * S + 0.5} y={r * S + 0.5} width={S - 2} height={S - 2} rx="1.5" fill="none" stroke="#ef4444" strokeOpacity="0.5" strokeDasharray="2 1.5" />)}
                </g>
            );
        }
        case 'paddleduel':
            return (
                <g>
                    <rect x="50" y="10" width="100" height="120" rx="4" fill="none" stroke="#fef3c7" strokeOpacity="0.35" strokeWidth="2" />
                    <line x1="50" y1="70" x2="150" y2="70" stroke="#fef3c7" strokeOpacity="0.35" strokeWidth="2" strokeDasharray="6 5" />
                    <rect x="72" y="18" width="34" height="7" rx="3.5" fill="#fbbf24" />
                    <rect x="96" y="114" width="34" height="7" rx="3.5" fill="#fef3c7" />
                    <rect x="117" y="64" width="9" height="9" fill="#fff" />
                    {[0, 1, 2].map(i => <rect key={i} x={126 + i * 8} y={74 + i * 9} width="6" height="6" fill="#fff" opacity={0.4 - i * 0.12} />)}
                    <text x="62" y="62" fontSize="16" fontWeight="900" fill="#fef3c7" opacity="0.5" fontFamily="monospace">3</text>
                    <text x="62" y="94" fontSize="16" fontWeight="900" fill="#fef3c7" opacity="0.5" fontFamily="monospace">5</text>
                </g>
            );
        case 'stardefender': {
            const alien = (x, y, col) => (
                <g transform={`translate(${x} ${y})`} fill={col}>
                    <rect x="-6" y="-3" width="12" height="6" /><rect x="-8" y="0" width="2" height="5" /><rect x="6" y="0" width="2" height="5" />
                    <rect x="-4" y="-6" width="2" height="3" /><rect x="2" y="-6" width="2" height="3" /><rect x="-3" y="-1" width="2" height="2" fill="#0b0b2b" /><rect x="1" y="-1" width="2" height="2" fill="#0b0b2b" />
                </g>
            );
            return (
                <g>
                    {[...Array(30)].map((_, i) => <rect key={i} x={(i * 37) % 200} y={(i * 23) % 140} width="1.5" height="1.5" fill="#fff" opacity="0.6" />)}
                    {[0, 1, 2].map(r => [0, 1, 2, 3, 4, 5].map(c => <React.Fragment key={`${r}${c}`}>{alien(42 + c * 23, 22 + r * 17, ['#f472b6', '#a3e635', '#22d3ee'][r])}</React.Fragment>))}
                    <rect x="99" y="80" width="2" height="10" fill="#fde047" />
                    <g transform="translate(100 118)" fill="#e0e7ff">
                        <rect x="-11" y="0" width="22" height="6" /><rect x="-7" y="-4" width="14" height="4" /><rect x="-2" y="-9" width="4" height="5" />
                    </g>
                    {[50, 100, 150].map(x => <path key={x} d={`M${x - 12} 106 h24 v-6 a6 6 0 0 0 -6 -6 h-12 a6 6 0 0 0 -6 6 z`} fill="#22c55e" opacity="0.8" />)}
                </g>
            );
        }
        case 'tile2048': {
            const t = [[2, '#fde7c8', '#7c2d12'], [4, '#fcd9a8', '#7c2d12'], [8, '#fb923c', '#fff'], [16, '#f97316', '#fff'], [32, '#ef4444', '#fff'], [64, '#dc2626', '#fff'], [128, '#facc15', '#fff'], [2048, '#eab308', '#fff']];
            const grid = [[0, 1, 2, null], [3, null, 4, 1], [null, 5, 6, 0], [1, 0, null, 7]];
            return (
                <g transform="translate(52 12)">
                    <rect x="-4" y="-4" width="104" height="116" rx="8" fill="#7c4a2a" opacity="0.7" />
                    {grid.map((row, r) => row.map((v, c) => (
                        <g key={`${r}${c}`}>
                            <rect x={c * 24 + 1} y={r * 27 + 1} width="22" height="25" rx="4" fill={v == null ? '#a16207' : t[v][1]} opacity={v == null ? 0.35 : 1} />
                            {v != null && <text x={c * 24 + 12} y={r * 27 + 18} textAnchor="middle" fontSize={t[v][0] >= 1000 ? 7 : 10} fontWeight="900" fill={t[v][2]} fontFamily="Outfit, sans-serif">{t[v][0]}</text>}
                        </g>
                    )))}
                </g>
            );
        }
        case 'glowmaze': {
            // neon maze, glowing hero chasing ghost-lights, dots
            const walls = ['M20 20 H90 M110 20 H180', 'M20 20 V60 M180 20 V60', 'M44 44 H76 M124 44 H156', 'M100 20 V48', 'M20 80 V120 H180 V80', 'M44 96 H90 M110 96 H156', 'M66 64 H134'];
            return (
                <g>
                    <rect x="12" y="12" width="176" height="116" rx="12" fill="#05031a" opacity="0.65" />
                    <g fill="none" stroke="#818cf8" strokeWidth="5" strokeLinecap="round" filter={`url(#${id}-glow)`}>{walls.map((d, i) => <path key={i} d={d} />)}</g>
                    <g fill="none" stroke="#e0e7ff" strokeWidth="1.4" strokeLinecap="round" opacity="0.8">{walls.map((d, i) => <path key={i} d={d} />)}</g>
                    {[...Array(12)].map((_, i) => <circle key={i} cx={34 + i * 12} cy="32" r="2" fill="#fde68a" />)}
                    {[...Array(8)].map((_, i) => <circle key={`b${i}`} cx={54 + i * 12} cy="84" r="2" fill="#fde68a" />)}
                    <circle cx="32" cy="108" r="5.5" fill="#fef08a" filter={`url(#${id}-glow)`} />
                    <g transform="translate(70 62)" filter={`url(#${id}-glow)`}>
                        <path d="M0 0 L13 -8 A15 15 0 1 0 13 8 Z" fill="#facc15" />
                        <circle cx="-2" cy="-7" r="2.4" fill="#1e1b4b" />
                    </g>
                    {[['#f43f5e', 128], ['#22d3ee', 152]].map(([c, x], i) => (
                        <g key={i} transform={`translate(${x} 62)`}>
                            <path d="M-11 10 V-2 A11 11 0 0 1 11 -2 V10 L7 6 L3 10 L-1 6 L-5 10 L-8 6 Z" fill={c} opacity="0.9" filter={`url(#${id}-glow)`} />
                            <circle cx="-4" cy="-2" r="3" fill="#fff" /><circle cx="4" cy="-2" r="3" fill="#fff" />
                            <circle cx="-5" cy="-2" r="1.4" fill="#1e1b4b" /><circle cx="3" cy="-2" r="1.4" fill="#1e1b4b" />
                        </g>
                    ))}
                </g>
            );
        }
        case 'pinball': {
            return (
                <g>
                    <defs>
                        <radialGradient id={`${id}-pb`} cx="35%" cy="30%" r="70%"><stop offset="0" stopColor="#fff" /><stop offset="0.4" stopColor="#cbd5e1" /><stop offset="1" stopColor="#475569" /></radialGradient>
                    </defs>
                    <path d="M40 140 L40 30 Q100 -6 160 30 L160 140 Z" fill="#1a0b2e" opacity="0.7" stroke="#f472b6" strokeWidth="2.5" />
                    {[[78, 46, '#f472b6'], [122, 46, '#22d3ee'], [100, 70, '#facc15']].map(([x, y, c], i) => (
                        <g key={i} filter={`url(#${id}-glow)`}>
                            <circle cx={x} cy={y} r="12" fill={c} opacity="0.35" />
                            <circle cx={x} cy={y} r="8" fill={c} stroke="#fff" strokeWidth="2" />
                        </g>
                    ))}
                    {[0, 1, 2, 3].map(i => <rect key={i} x={62 + i * 22} y="92" width="8" height="12" rx="3" fill={i === 1 ? '#facc15' : '#7c3aed'} opacity="0.9" />)}
                    <path d="M58 126 L92 134" stroke="#f9a8d4" strokeWidth="7" strokeLinecap="round" />
                    <path d="M142 126 L108 118" stroke="#f9a8d4" strokeWidth="7" strokeLinecap="round" />
                    <circle cx="132" cy="88" r="7" fill={`url(#${id}-pb)`} />
                    <path d="M118 102 Q126 96 130 92" stroke="#fff" strokeOpacity="0.5" strokeWidth="2" fill="none" strokeDasharray="2 3" />
                    <text x="100" y="24" textAnchor="middle" fontSize="11" fontWeight="900" fill="#fde047" fontFamily="Outfit, sans-serif" filter={`url(#${id}-glow)`}>×5</text>
                </g>
            );
        }
        case 'skyhopper': {
            return (
                <g>
                    <circle cx="160" cy="34" r="16" fill="#fde68a" opacity="0.85" />
                    {[[24, 30], [118, 22], [70, 50]].map(([x, y], i) => <ellipse key={i} cx={x} cy={y} rx="20" ry="7" fill="#fff" opacity="0.7" />)}
                    {[[30, 0, 46], [110, 0, 30], [30, 92, 140], [110, 78, 140]].map(([x, y1, y2], i) => (
                        <g key={i}>
                            <rect x={x} y={y1} width="26" height={y2 - y1} fill="#22c55e" stroke="#14532d" strokeWidth="2" />
                            <rect x={x + 3} y={y1} width="6" height={y2 - y1} fill="#fff" opacity="0.3" />
                            <rect x={x - 3} y={y1 === 0 ? y2 - 9 : y1} width="32" height="9" rx="2" fill="#16a34a" stroke="#14532d" strokeWidth="2" />
                        </g>
                    ))}
                    <g transform="translate(86 66) rotate(-14)">
                        <ellipse rx="13" ry="11" fill="#38bdf8" stroke="#075985" strokeWidth="2" />
                        <ellipse cx="-3" cy="2" rx="8" ry="5" fill="#e0f2fe" />
                        <path d="M-6 -2 q-10 -8 -14 2 q8 2 14 -2" fill="#7dd3fc" stroke="#075985" strokeWidth="1.5" />
                        <circle cx="5" cy="-4" r="3.6" fill="#fff" /><circle cx="6" cy="-4" r="1.7" fill="#0f172a" />
                        <path d="M12 -1 l7 2 l-7 3 z" fill="#fb923c" />
                    </g>
                    <text x="100" y="128" textAnchor="middle" fontSize="16" fontWeight="900" fill="#fff" fontFamily="Outfit, sans-serif" stroke="#0c4a6e" strokeWidth="3" paintOrder="stroke">27</text>
                </g>
            );
        }
        case 'pixelrun': {
            const B = 8;
            const blk = (x, y, c, k) => <g key={k}><rect x={x} y={y} width={B} height={B} fill={c} /><rect x={x} y={y} width={B} height="2" fill="#fff" opacity="0.35" /><rect x={x} y={y + B - 2} width={B} height="2" fill="#000" opacity="0.25" /></g>;
            return (
                <g>
                    {[...Array(25)].map((_, i) => blk(i * B, 116, '#92400e', `g${i}`))}
                    {[...Array(25)].map((_, i) => <rect key={`t${i}`} x={i * B} y="112" width={B} height="5" fill="#65a30d" />)}
                    {[0, 1, 2, 3].map(i => blk(110 + i * B, 72, '#b45309', `p${i}`))}
                    {blk(126, 40, '#facc15', 'q')}
                    <text x="130" y="47" textAnchor="middle" fontSize="7" fontWeight="900" fill="#92400e">?</text>
                    {[[60, 60], [74, 52], [88, 60]].map(([x, y], i) => <g key={i}><circle cx={x} cy={y} r="4.5" fill="#facc15" stroke="#a16207" strokeWidth="1.2" /><rect x={x - 1} y={y - 2.5} width="2" height="5" fill="#a16207" /></g>)}
                    <g transform="translate(44 88)">
                        <rect x="0" y="0" width="16" height="8" fill="#ef4444" />
                        <rect x="2" y="8" width="12" height="9" fill="#fcd9b6" />
                        <rect x="9" y="10" width="2" height="2" fill="#0f172a" />
                        <rect x="0" y="17" width="16" height="6" fill="#2563eb" />
                        <rect x="-2" y="18" width="4" height="4" fill="#fcd9b6" />
                        <rect x="0" y="23" width="6" height="2" fill="#78350f" /><rect x="10" y="23" width="6" height="2" fill="#78350f" />
                    </g>
                    <g transform="translate(160 100)"><path d="M-8 12 Q-8 0 0 0 Q8 0 8 12 Z" fill="#a855f7" stroke="#581c87" strokeWidth="1.5" /><circle cx="-3" cy="5" r="1.6" fill="#fff" /><circle cx="3" cy="5" r="1.6" fill="#fff" /></g>
                    <g transform="translate(184 40)"><rect x="0" y="0" width="2.5" height="72" fill="#e5e7eb" /><path d="M2.5 2 L18 8 L2.5 14 Z" fill="#22c55e" /></g>
                </g>
            );
        }
        case 'minesweep': {
            const g = [[1, 1, 2, 'F', 1], [1, 'm', 3, 2, 1], [1, 2, 'F', 1, 0], [0, 1, 1, 1, 0]];
            const col = { 1: '#60a5fa', 2: '#4ade80', 3: '#f87171' };
            return (
                <g transform="translate(46 14)">
                    <rect x="-4" y="-4" width={5 * 22 + 6} height={4 * 26 + 6} rx="8" fill="#0f172a" opacity="0.7" />
                    {g.map((row, r) => row.map((v, c) => {
                        const open = v !== 'F' && v !== 'm' && (r + c) % 4 !== 3;
                        return (
                            <g key={`${r}-${c}`} transform={`translate(${c * 22} ${r * 26})`}>
                                <rect width="20" height="24" rx="4" fill={open ? '#1e293b' : '#64748b'} stroke={open ? '#334155' : '#cbd5e1'} strokeWidth="1" />
                                {!open && <rect x="2" y="2" width="16" height="5" rx="2" fill="#fff" opacity="0.25" />}
                                {open && typeof v === 'number' && v > 0 && <text x="10" y="17" textAnchor="middle" fontSize="13" fontWeight="900" fill={col[v]} fontFamily="Outfit, sans-serif">{v}</text>}
                                {v === 'F' && <g transform="translate(10 12)"><rect x="-0.8" y="-7" width="1.6" height="13" fill="#e2e8f0" /><path d="M0.8 -7 L8 -4 L0.8 -1 Z" fill="#ef4444" /></g>}
                                {v === 'm' && <g transform="translate(10 12)" filter={`url(#${id}-glow)`}><circle r="6" fill="#0f172a" stroke="#f97316" strokeWidth="1.5" />{[0, 45, 90, 135].map(a => <rect key={a} x="-0.8" y="-9" width="1.6" height="18" fill="#0f172a" transform={`rotate(${a})`} />)}<circle cx="-2" cy="-2" r="1.6" fill="#fff" /></g>}
                            </g>
                        );
                    }))}
                </g>
            );
        }
        case 'sudoku': {
            const nums = [[5, 3, 0, 0, 7], [6, 0, 0, 1, 9], [0, 9, 8, 0, 0], [8, 0, 0, 0, 6]];
            return (
                <g transform="translate(52 14) rotate(-4)">
                    <rect x="0" y="0" width="100" height="112" rx="8" fill="#eef2ff" stroke="#4338ca" strokeWidth="2.5" />
                    {[1, 2, 3, 4].map(i => <line key={`v${i}`} x1={i * 20} y1="4" x2={i * 20} y2="108" stroke="#a5b4fc" strokeWidth={i === 3 ? 2 : 0.8} />)}
                    {[1, 2, 3].map(i => <line key={`h${i}`} x1="4" y1={i * 28} x2="96" y2={i * 28} stroke="#a5b4fc" strokeWidth={i === 2 ? 2 : 0.8} />)}
                    <rect x="40" y="28" width="20" height="28" fill="#818cf8" opacity="0.35" />
                    {nums.map((row, r) => row.map((v, c) => v ? <text key={`${r}-${c}`} x={c * 20 + 10} y={r * 28 + 19} textAnchor="middle" fontSize="14" fontWeight="800" fill={(r + c) % 3 === 0 ? '#4338ca' : '#1e1b4b'} fontFamily="Outfit, sans-serif">{v}</text> : null))}
                    <g fontSize="6" fill="#6366f1" fontWeight="700"><text x="44" y="36">2</text><text x="52" y="36">4</text><text x="44" y="50">7</text></g>
                </g>
            );
        }
        case 'ringsplash': {
            const ring = (x, y, c, ry, k) => (
                <g key={k}>
                    <ellipse cx={x} cy={y + 1} rx="13" ry={ry} fill="none" stroke="#000" strokeOpacity="0.25" strokeWidth="6" />
                    <ellipse cx={x} cy={y} rx="13" ry={ry} fill="none" stroke={c} strokeWidth="5" />
                    <ellipse cx={x} cy={y - 1} rx="13" ry={ry} fill="none" stroke="#fff" strokeOpacity="0.5" strokeWidth="1.2" strokeDasharray="10 60" />
                </g>
            );
            return (
                <g>
                    <rect x="18" y="12" width="164" height="118" rx="18" fill="#ffb703" />
                    <rect x="26" y="20" width="148" height="96" rx="12" fill="#1b8fc4" />
                    <rect x="26" y="20" width="148" height="40" rx="12" fill="#3fd3e8" opacity="0.5" />
                    <rect x="26" y="102" width="148" height="14" rx="4" fill="#f3d79a" />
                    {[75, 125].map(x => <g key={x}><rect x={x - 3} y="62" width="6" height="42" rx="3" fill="#ffe27a" /><circle cx={x} cy="62" r="4.5" fill="#fff2b0" /></g>)}
                    {ring(75, 98, '#ff3d71', 4, 'a')}
                    {ring(75, 92, '#38b6ff', 4, 'b')}
                    {ring(125, 98, '#3ddc84', 4, 'c')}
                    {ring(52, 44, '#b26bff', 9, 'd')}
                    {ring(150, 56, '#ffb21e', 6, 'e')}
                    {ring(100, 34, '#ff7a3d', 11, 'f')}
                    {[[40, 90], [44, 78], [160, 86], [156, 72], [100, 60]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r={2 + (i % 2)} fill="none" stroke="#fff" strokeOpacity="0.8" />)}
                    <circle cx="44" cy="122" r="6" fill="#e11d48" /><circle cx="156" cy="122" r="6" fill="#2563eb" />
                </g>
            );
        }
        case 'colorpour': {
            const glass = (x, cols, k, tilt = 0, cork = false) => (
                <g key={k} transform={`translate(${x} 34) rotate(${tilt} 12 40)`}>
                    <ellipse cx="12" cy="86" rx="15" ry="4" fill="#000" opacity="0.3" />
                    <clipPath id={`${id}-cp${k}`}><path d="M2 6 V70 a10 10 0 0 0 20 0 V6 Z" /></clipPath>
                    <g clipPath={`url(#${id}-cp${k})`}>
                        {cols.map((c, i) => <rect key={i} x="0" y={66 - i * 16} width="24" height="17" fill={c} />)}
                        {cols.length > 0 && <ellipse cx="12" cy={66 - (cols.length - 1) * 16} rx="11" ry="2.5" fill="#fff" opacity="0.35" />}
                    </g>
                    <path d="M2 6 V70 a10 10 0 0 0 20 0 V6" fill="none" stroke="#e0f7ff" strokeWidth="2" opacity="0.85" />
                    <rect x="5" y="12" width="3" height="48" rx="1.5" fill="#fff" opacity="0.45" />
                    <rect x="0" y="2" width="24" height="5" rx="2.5" fill="#cdefff" />
                    {cork && <rect x="5" y="-6" width="14" height="9" rx="2" fill="#b07338" />}
                </g>
            );
            return (
                <g>
                    {glass(22, ['#ff3b5c', '#38b6ff', '#ffd60a', '#a855f7'], 'a')}
                    {glass(62, ['#4ade3b', '#4ade3b', '#4ade3b', '#4ade3b'], 'b', 0, true)}
                    {glass(102, ['#38b6ff', '#ff3b5c'], 'c')}
                    <path d="M142 30 q6 -10 14 -4 q-4 16 -4 40" stroke="#ff3b5c" strokeWidth="5" fill="none" strokeLinecap="round" opacity="0.9" />
                    {glass(138, ['#ffd60a', '#a855f7', '#ff3b5c'], 'd', -28)}
                    <path d="M92 18 l3 -7 l3 7 l7 3 l-7 3 l-3 7 l-3 -7 l-7 -3 z" fill="#fde047" filter={`url(#${id}-glow)`} />
                </g>
            );
        }
        case 'memoryflip': {
            const face = (x, y, rot, icon, k) => (
                <g key={k} transform={`translate(${x} ${y}) rotate(${rot})`}>
                    <rect x="-16" y="-21" width="32" height="42" rx="6" fill="#000" opacity="0.3" transform="translate(2 3)" />
                    <rect x="-16" y="-21" width="32" height="42" rx="6" fill="#fff" stroke="#10b981" strokeWidth="2" />
                    {icon}
                </g>
            );
            const back = (x, y, rot, k) => (
                <g key={k} transform={`translate(${x} ${y}) rotate(${rot})`}>
                    <rect x="-16" y="-21" width="32" height="42" rx="6" fill="#000" opacity="0.3" transform="translate(2 3)" />
                    <rect x="-16" y="-21" width="32" height="42" rx="6" fill="#059669" stroke="#a7f3d0" strokeWidth="2" />
                    <path d="M0 -10 L8 0 L0 10 L-8 0 Z" fill="#a7f3d0" opacity="0.6" />
                </g>
            );
            const star = <path d="M0 -10 L3 -3 L10 -3 L4.5 1.5 L6.5 9 L0 4.5 L-6.5 9 L-4.5 1.5 L-10 -3 L-3 -3 Z" fill="#facc15" stroke="#a16207" strokeWidth="1" />;
            const apple = <g><circle r="9" fill="#ef4444" /><rect x="-1" y="-13" width="2" height="5" fill="#78350f" /><ellipse cx="4" cy="-11" rx="4" ry="2" fill="#22c55e" /><ellipse cx="-3" cy="-3" rx="3" ry="2" fill="#fff" opacity="0.5" /></g>;
            return (
                <g>
                    {back(40, 40, -10, 'a')}
                    {face(80, 46, -4, star, 'b')}
                    {face(122, 46, 5, star, 'c')}
                    {back(162, 40, 10, 'd')}
                    {face(60, 104, 6, apple, 'e')}
                    {back(100, 100, 0, 'f')}
                    {back(140, 104, -6, 'g')}
                    <path d="M92 20 l3 -7 l3 7 l7 3 l-7 3 l-3 7 l-3 -7 l-7 -3 z" fill="#fde047" filter={`url(#${id}-glow)`} />
                </g>
            );
        }
        case 'moodu':
            return (
                <g>
                    <ellipse cx="100" cy="112" rx="78" ry="16" fill="#000" opacity="0.3" />
                    <g transform="translate(62 76) rotate(-14)">
                        <rect x="-19" y="-27" width="38" height="54" rx="5" fill="#fffaf0" stroke="#e7d9b8" strokeWidth="1.5" />
                        <text x="-13" y="-11" fontSize="13" fontWeight="900" fill="#c8213f">2</text>
                        <path d="M0 -2 C-6 -9 -12 -3 0 9 C12 -3 6 -9 0 -2 Z" fill="#c8213f" />
                    </g>
                    <g transform="translate(100 64)">
                        <rect x="-19" y="-27" width="38" height="54" rx="5" fill="#7f1d1d" stroke="#fde68a" strokeWidth="1.5" />
                        <rect x="-14" y="-22" width="28" height="44" rx="3" fill="none" stroke="#fde68a" strokeWidth="1" opacity="0.6" />
                        <text x="0" y="9" fontSize="24" fontWeight="900" fill="#fde68a" textAnchor="middle">?</text>
                    </g>
                    <g transform="translate(138 76) rotate(14)">
                        <rect x="-19" y="-27" width="38" height="54" rx="5" fill="#fffaf0" stroke="#e7d9b8" strokeWidth="1.5" />
                        <text x="-13" y="-11" fontSize="13" fontWeight="900" fill="#161a24">Q</text>
                        <path d="M0 -8 C-4 -2 -11 1 -11 6 C-11 10 -6 11 -2 8 L-4 14 L4 14 L2 8 C6 11 11 10 11 6 C11 1 4 -2 0 -8 Z" fill="#161a24" />
                    </g>
                    <g transform="translate(150 112)">
                        <ellipse cx="0" cy="3" rx="14" ry="5" fill="#7c2d12" />
                        <ellipse cx="0" cy="0" rx="14" ry="5" fill="#f59e0b" stroke="#fff7d6" strokeWidth="1.2" />
                        <ellipse cx="0" cy="-5" rx="14" ry="5" fill="#e11d48" stroke="#fff7d6" strokeWidth="1.2" />
                    </g>
                </g>
            );
        case 'truthdare':
            return (
                <g>
                    <circle cx="100" cy="70" r="46" fill="none" stroke="#f472b6" strokeWidth="2.5" strokeDasharray="6 6" opacity="0.55" />
                    <g transform="translate(100 70) rotate(32)">
                        <path d="M-8 -36 L8 -36 L9 -20 C14 -12 16 -2 16 14 L16 32 C16 38 11 42 5 42 L-5 42 C-11 42 -16 38 -16 32 L-16 14 C-16 -2 -14 -12 -9 -20 Z"
                            fill="#ec4899" stroke="#fde68a" strokeWidth="2.5" />
                        <rect x="-7" y="-42" width="14" height="7" rx="2" fill="#fbbf24" />
                        <ellipse cx="-6" cy="4" rx="3" ry="14" fill="#fff" opacity="0.35" />
                    </g>
                    <circle cx="48" cy="40" r="11" fill="#38bdf8" stroke="#fff" strokeWidth="2" />
                    <text x="48" y="44" textAnchor="middle" fontSize="11" fontWeight="900" fill="#fff">T</text>
                    <circle cx="152" cy="100" r="11" fill="#f43f5e" stroke="#fff" strokeWidth="2" />
                    <text x="152" y="104" textAnchor="middle" fontSize="11" fontWeight="900" fill="#fff">D</text>
                </g>
            );
        default:
            return null;
    }
}

// Cached cover: the SVG is turned into an image once per game, so lists of covers
// (home shelves) don't rebuild and re-rasterise ~40 live SVG trees on every visit.
const artCache = new Map();
export function GameArtImg({ game, className = '' }) {
    let url = artCache.get(game.key);
    if (!url) {
        const markup = renderToStaticMarkup(<GameArt game={game} />);
        url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
        artCache.set(game.key, url);
    }
    return <img src={url} alt="" aria-hidden="true" decoding="async" draggable={false} className={`object-cover ${className}`} />;
}

export default function GameArt({ game, className = '' }) {
    const id = useId().replace(/:/g, '');
    return (
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 140" className={className} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
            <defs>
                <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor={game.to} />
                    <stop offset="100%" stopColor={game.from} />
                </linearGradient>
                <radialGradient id={`${id}-spot`} cx="70%" cy="20%" r="80%">
                    <stop offset="0%" stopColor="#fff" stopOpacity="0.35" />
                    <stop offset="60%" stopColor="#fff" stopOpacity="0" />
                </radialGradient>
                <filter id={`${id}-glow`} x="-50%" y="-50%" width="200%" height="200%">
                    <feGaussianBlur stdDeviation="2.5" result="b" />
                    <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
                </filter>
            </defs>
            <rect width="200" height="140" fill={`url(#${id}-bg)`} />
            <rect width="200" height="140" fill={`url(#${id}-spot)`} />
            <g opacity="0.08" stroke="#fff">
                {[...Array(9)].map((_, i) => <line key={i} x1={i * 25} y1="0" x2={i * 25 - 60} y2="140" strokeWidth="10" />)}
            </g>
            <Scene game={game} id={id} />
        </svg>
    );
}
