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
            const body = [[3, 8], [4, 8], [5, 8], [6, 8], [6, 7], [6, 6], [7, 6], [8, 6], [9, 6], [10, 6], [10, 7]];
            return (
                <g>
                    <rect x="20" y="14" width="160" height="112" rx="8" fill="#c7d98a" />
                    {body.map(([c, r], i) => <rect key={i} x={20 + c * 12 + 1} y={14 + r * 12 + 1 - 30} width="10" height="10" rx="1.5" fill="#24350c" />)}
                    <rect x={20 + 10 * 12 + 3} y={14 + 7 * 12 - 30 + 3} width="2.5" height="2.5" fill="#c7d98a" />
                    <rect x={20 + 13 * 12 + 2} y={14 + 4 * 12 - 30 + 2} width="8" height="8" rx="4" fill="#24350c" />
                    <text x="28" y="118" fontSize="9" fontWeight="900" fill="#24350c" fontFamily="monospace">SCORE 0420</text>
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
        case 'dropball':
        case 'laneracer':
        case 'spaceraid': {
            const px = (x, y, w = 1, h = 1) => <rect x={64 + x * 4} y={26 + y * 4} width={w * 4 - 0.6} height={h * 4 - 0.6} fill="#0f380f" />;
            const scene = {
                dropball: [...[[0, 6, 6], [9, 6, 9]].map(([x, y, w]) => px(x, y, w, 1)), ...[[3, 13, 9], [0, 13, 1]].map(([x, y, w]) => px(x, y, w, 1)), px(7, 4, 2, 2), ...[0, 2, 4, 6, 8, 10, 12, 14, 16].map(x => px(x, 0, 1, 1))],
                laneracer: [px(0, 0, 1, 18), px(17, 0, 1, 18), ...[2, 7, 12].map(y => px(6, y, 1, 2)), ...[2, 7, 12].map(y => px(11, y, 1, 2)), px(13, 11, 3, 1), px(12, 12, 1, 3), px(14, 12, 1, 1), px(16, 12, 1, 3), px(13, 14, 3, 1), px(3, 2, 2, 1), px(2, 3, 4, 2), px(3, 5, 2, 1)],
                spaceraid: [px(1, 8, 3, 1), px(2, 7, 1, 3), px(4, 8, 1, 1), ...[6, 8, 10].map(x => px(x, 8, 1, 1)), px(13, 3, 3, 2), px(12, 4, 1, 1), px(14, 12, 2, 2), px(13, 13, 1, 1), px(16, 6, 1, 1), px(9, 1, 1, 1), px(4, 15, 1, 1)],
            }[game.key];
            return (
                <g>
                    <rect x="46" y="4" width="108" height="132" rx="22" fill="#1e293b" />
                    <rect x="46" y="4" width="108" height="40" rx="22" fill="#fff" opacity="0.06" />
                    <rect x="58" y="18" width="84" height="80" rx="6" fill="#9bbc0f" stroke="#0f380f" strokeWidth="2" />
                    <rect x="58" y="18" width="84" height="80" rx="6" fill="#fff" opacity="0.08" />
                    {scene}
                    {[0, 1, 2].map(r => [0, 1, 2].map(c => <rect key={`${r}${c}`} x={70 + c * 22} y={104 + r * 9} width="16" height="6" rx="3" fill="#cbd5e1" opacity="0.85" />))}
                </g>
            );
        }
        default:
            return null;
    }
}

export default function GameArt({ game, className = '' }) {
    const id = useId().replace(/:/g, '');
    return (
        <svg viewBox="0 0 200 140" className={className} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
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
