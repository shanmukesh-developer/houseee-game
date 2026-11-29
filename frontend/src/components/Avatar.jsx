import { useId } from 'react'

/*
 * Illustrated player avatars (original art, pure SVG, no images / network).
 * 16 head-and-shoulders portraits drawn on a 100x100 canvas with flat cel
 * shading (base / shade / highlight per area). Unknown ids (old emoji
 * avatars, names, empty) fall back to a coloured circle with the emoji or
 * the first letter.
 */

// eslint-disable-next-line react-refresh/only-export-components
export const AVATAR_IDS = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9', 'a10', 'a11', 'a12', 'a13', 'a14', 'a15', 'a16']

// eslint-disable-next-line react-refresh/only-export-components
export const AVATAR_NAMES = {
  a1: 'Ace', a2: 'DJ Beat', a3: 'Blaze', a4: 'Maharaja', a5: 'Brainiac', a6: 'Captain', a7: 'Ronin', a8: 'Sunny',
  a9: 'Rani', a10: 'Topper', a11: 'Mallika', a12: 'Zippy', a13: 'Groove', a14: 'Bubbles', a15: 'Neon', a16: 'Noor',
}

/* ---------- palette ---------- */
const SKIN = {
  fair: ['#fadcc0', '#e8b28a'],
  light: ['#f2c49a', '#d79b6e'],
  wheat: ['#e0a674', '#bf8253'],
  tan: ['#c68856', '#a2673b'],
  brown: ['#9f6640', '#7c4a29'],
  deep: ['#77472a', '#58321a'],
}
const HAIRC = {
  black: ['#26222d', '#121016', '#5a546c'],
  dark: ['#3a271f', '#20140e', '#7a5440'],
  brown: ['#5b3a25', '#3a2416', '#9a6a4c'],
  blue: ['#23263a', '#10121d', '#5d7ddc'],
  plum: ['#2d1f33', '#170f1b', '#f472b6'],
  teal: ['#2bb3a3', '#1b867b', '#8ee6da'],
}

/* ---------- helpers ---------- */
const ln = (c, w = 1.2, o) => ({ fill: 'none', stroke: c, strokeWidth: w, strokeLinecap: 'round', strokeLinejoin: 'round', opacity: o })
const circ = (cx, cy, r) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0Z`
function cloud(cx, cy, rx, ry, n, d) {
  let s = ''
  for (let i = 0; i <= n; i += 1) {
    const a = (i / n) * Math.PI * 2
    const x = (cx + rx * Math.cos(a)).toFixed(1)
    const y = (cy + ry * Math.sin(a)).toFixed(1)
    if (i === 0) { s = `M${x} ${y}`; continue }
    const m = ((i - 0.5) / n) * Math.PI * 2
    s += `Q${(cx + rx * (1 + d) * Math.cos(m)).toFixed(1)} ${(cy + ry * (1 + d) * Math.sin(m)).toFixed(1)} ${x} ${y}`
  }
  return `${s}Z`
}

/* ---------- shared shapes ---------- */
const FACE_M = 'M50 22 C61.5 22 70 30 70 44 C70 57 63 68.5 50 70.5 C37 68.5 30 57 30 44 C30 30 38.5 22 50 22Z'
const FACE_F = 'M50 23 C61 23 69.5 31 69.5 44 C69.5 56 61 68.5 50 70 C39 68.5 30.5 56 30.5 44 C30.5 31 39 23 50 23Z'
const FACE_SH = 'M63 22 C71 30 73 46 68 58 C64 66 58 70 50 72 L84 84 L84 14Z'
const HAIR_SH = 'M60 0 C74 14 82 36 79 100 L100 100 L100 0Z'
const BODY = 'M10 100 C10 86 24 77 40 73 L60 73 C76 77 90 86 90 100Z'
const BODY_SH = 'M66 74 C72 84 72 92 70 100 L100 100 L100 70Z'
const NECK = {
  tee: 'M42.5 56 L57.5 56 L58 74 Q50 84 42 74Z',
  scoop: 'M42.5 56 L57.5 56 L59.5 74 Q50 89 40.5 74Z',
  band: 'M42.5 56 L57.5 56 L58 76 L42 76Z',
}
const EAR_L = 'M31 42 C25.5 40.5 24.5 49.5 28 53.5 C29.5 55.3 31.2 55.2 32 54Z'
const EAR_R = 'M69 42 C74.5 40.5 75.5 49.5 72 53.5 C70.5 55.3 68.8 55.2 68 54Z'
const BEARD = 'M30.5 47 C30.5 60 38 72.5 50 74 C62 72.5 69.5 60 69.5 47 C68.5 54 66 58.5 62 60.5 C58 58 54 58.6 50 59 C46 58.6 42 58 38 60.5 C34 58.5 31.5 54 30.5 47Z'
const MOUSTACHE = 'M42.5 61 C45 58 48.5 58 50 59.5 C51.5 58 55 58 57.5 61 C55 60.4 52.5 61 50 61 C47.5 61 45 60.4 42.5 61Z'
const HANDLEBAR = 'M40.5 59.5 C41.5 61 43 61 44 60 C46 58 48.5 58 50 59.4 C51.5 58 54 58 56 60 C57 61 58.5 61 59.5 59.5 C59 62.5 55 62.5 50 61.4 C45 62.5 41 62.5 40.5 59.5Z'
const curls = (d, c, w = 1.2, o) => <path d={d} {...ln(c, w, o)} />

/* ---------- hair styles: back (behind head), front (over face), over (in front of shoulders) ---------- */
const HAIR = {
  sidepart: {
    front: 'M29 46 C27 28 35 15 51 14 C67 14 74 26 71 46 C69 39 67 34 63 31 C56 34 45 32 40 26 C37 31 33 35 31 40 Z',
    hl: 'M35 25 Q42 17 52 17',
    fx: ({ h }) => curls('M46 21 Q55 18 64 23', h[1], 1),
  },
  curlyTop: {
    front: 'M29 44 C24 40 25 33 29 31 C26 25 31 19 37 20 C38 13 46 11 50 15 C54 10 63 12 64 19 C70 18 75 24 72 30 C76 34 75 41 71 44 C70 38 66 34 62 34 C60 37 55 37 53 34 C50 37 45 37 43 34 C40 37 35 37 34 35 C32 37 31 40 31 44 Z',
    fx: ({ h }) => (<>
      {curls('M36 25 q3 -3.5 6 0 M47 18 q3 -3.5 6 0 M57 24 q3 -3.5 6 0 M41 30.5 q2.5 -3 5 0 M53 30 q2.5 -3 5 0 M63 30.5 q2 -2.5 4 0', h[1], 1.2)}
      {curls('M31 30 q2.5 -3 5 0 M40 21 q3 -3.5 6 0 M51 13.5 q2.5 -2.5 5 0', h[2], 1.3, 0.85)}
    </>),
  },
  spiky: {
    front: 'M29 46 C27 36 28 30 31 26 L24 22 L33 20 L30 11 L40 16 L44 7 L50 14 L58 6 L60 15 L70 10 L68 20 L77 21 L70 27 C73 32 72 40 71 46 C69 39 67 35 63 33 L58 36 L55 31 L49 35 L46 30 L40 35 L38 31 C34 34 32 39 31 42 Z',
    hl: 'M33 22 L38 18 M41 15 L44 11 M51 14 L56 9.5 M36 27 Q44 20 54 19',
  },
  swept: {
    front: 'M29 48 C25 34 29 18 44 14 C56 10 70 15 73 28 C75 35 73 42 71 48 C70 41 68 36 65 33 C60 29 52 28 46 30 C40 31 35 34 32 40 Z',
    hl: 'M33 30 Q38 18 52 15',
    fx: ({ h }) => curls('M40 24 Q50 17 62 21 M36 30 Q46 22 58 25', h[1], 1),
  },
  messy: {
    front: 'M28 46 C25 30 33 14 50 13 C68 13 76 28 72 46 C71 40 69 37 67 35 L66 39.5 C64 35.5 61.5 33.5 59 32.5 L58 38.5 C55.5 34 51.5 32.5 48 33 L45.5 39 C44.5 34.5 41.5 33 38.5 34 L36.5 39.5 C35.5 36.5 33.5 36.5 31.5 40.5 Z',
    hl: 'M34 26 Q40 17 50 16',
    fx: ({ h }) => curls('M44 18 Q50 24 48 32 M56 17 Q60 24 59 31', h[1], 1),
  },
  capShort: {
    front: 'M29.5 47 C28.5 40 29 36 30.5 33 L69.5 33 C71 36 71.5 40 70.5 47 C69 41 67.5 38.5 65 37.5 L35 37.5 C32.5 38.5 31 41 31 45Z',
  },
  topknot: {
    back: circ(51, 11.5, 6.5),
    front: 'M30 44 C28 30 35 19 47 17.5 C59 16 70 22 71 34 C71.5 38 71 41 70 44 C68 37 64 33 58 31 C52 30 44 31 38 33 C34 35 32 39 31 42Z',
    hl: 'M35 27 Q41 20 50 19.5',
    fx: ({ h }) => curls('M38 27 Q48 20 60 23 M36 31 Q46 25 62 27', h[1], 0.9),
    bfx: ({ h }) => curls('M46 9 Q50 6.5 54 8', h[2], 1.2, 0.8),
    after: ({ h }) => curls('M45.5 16.5 Q51 19 56.5 16.5', h[2], 2),
  },
  buzz: {
    front: 'M30 42 C29 27 38 18 50 18 C62 18 71 27 70 42 C68.5 35 66 31 62 29.5 C55 28 45 28 38 29.5 C34 31 31.5 35 31 40Z',
    hl: 'M36 25 Q42 20.5 50 20.5',
    fx: ({ sk }) => curls('M62.5 22.5 L66.5 27.5', sk, 1),
  },
  longStraight: {
    back: 'M27 40 C25 24 36 14 50 14 C64 14 75 24 73 40 L76 84 C70 88 62 86 60 82 L40 82 C38 86 30 88 24 84Z',
    front: 'M29 52 C26 32 34 16 50 16 C66 16 74 32 71 52 C69 44 67 38 64 33 C59 30 53 27 50 23 C47 27 41 30 36 33 C33 38 31 44 30 52Z',
    hl: 'M33 32 Q36 21 46 18.5',
    over: ({ h }) => (<>
      <path d="M30.5 46 C28 60 30 74 25 92 C29 94 34 93 37 89 C34.5 76 34.5 62 34 50Z" fill={h[0]} />
      <path d="M69.5 46 C72 60 70 74 75 92 C71 94 66 93 63 89 C65.5 76 65.5 62 66 50Z" fill={h[1]} />
      {curls('M31.5 58 Q31.5 72 28.5 86', h[2], 1.4, 0.7)}
    </>),
  },
  bun: {
    back: circ(50, 12.5, 9.5),
    front: 'M30 46 C28 30 36 20 50 20 C64 20 72 30 70 46 C69 38 66 32 61 29.5 C55 28 46 27.5 40 29 C35 31 32 37 31 44Z',
    hl: 'M35 29 Q40 22.5 49 22',
    bfx: ({ h }) => curls('M44 9 Q49 5 55 8', h[2], 1.4, 0.8),
    after: ({ p }) => curls('M42 20.5 Q50 24 58 20.5', p.tie, 3),
    fx: ({ h }) => curls('M33 37 Q30 46 33.5 54', h[0], 1.2),
  },
  braid: {
    back: 'M64 40 C73 44 74 54 69.5 61 L63 59Z',
    front: 'M29 50 C26 30 36 17 52 17 C67 17 74 30 71 48 C69 40 66 35 62 32 C55 31 47 28 43 24 C40 30 35 34 32 39 C31 43 30 46 30 50Z',
    hl: 'M34 28 Q40 20 51 19',
    over: ({ h }) => {
      const seg = [[70, 91.5], [70.5, 85], [70.5, 78.5], [70, 72], [69, 65.5], [67.5, 59]]
      return (<>
        <path d="M68 95 L72 95 L71.5 100 L68.5 100Z" fill="#f59e0b" />
        {seg.map(([cx, cy], i) => (
          <g key={cy} transform={`rotate(${i % 2 ? 28 : -28} ${cx} ${cy})`}>
            <ellipse cx={cx} cy={cy} rx="4.6" ry="3.5" fill={h[0]} stroke={h[1]} strokeWidth=".9" />
            {curls(`M${cx - 2.6} ${cy - 1} Q${cx} ${cy - 2.6} ${cx + 2.4} ${cy - 1.2}`, h[2], 1, 0.7)}
          </g>
        ))}
        {curls('M67.5 94 L72.5 94', '#f59e0b', 2)}
      </>)
    },
  },
  bob: {
    back: 'M25 44 C23 24 36 13 50 13 C64 13 77 24 75 44 L76 63 C71 68 64 67 62 63 L38 63 C36 67 29 68 24 63Z',
    front: 'M27 52 C25 30 35 15 50 15 C65 15 75 30 73 52 L71 60 C69.5 50 68.5 43 67 38 Q62 40.5 58.5 37.5 Q54 40.5 50 37.5 Q46 40.5 41.5 37.5 Q38 40.5 33 38 C31.5 43 30.5 50 29 60Z',
    hl: 'M32 32 Q37 20 49 18',
    fx: ({ h }) => curls('M42 30 L41.5 37 M50 29 L50 36.5 M58 30 L58.5 37', h[1], 0.9),
  },
  curlyBig: {
    back: cloud(50, 40, 30, 31, 16, 0.14),
    front: 'M29 52 C25 36 31 22 41 19 C47 15 55 15 60 19 C69 22 75 36 71 52 C70 45 68 41 65.5 38 C63.5 41 59.5 41 57.5 38 C55.5 41 51.5 41 49.5 38 C47.5 41 43.5 41 41.5 38 C39.5 41 35.5 41 34 38.5 C31.5 42 30.5 47 29 52Z',
    hl: 'M34 30 q2.5 -3 5 0 M42 23 q3 -3.5 6 0 M52 21 q2.5 -3 5 0',
    fx: ({ h }) => curls('M58 27 q3 -3.5 6 0 M47 31 q2.5 -3 5 0', h[1], 1.1),
    bfx: ({ h }) => (<>
      {curls('M24 36 q3 -3 6 0 M22 50 q3 -3 6 0 M28 22 q3 -3 6 0 M40 11 q3 -3 6 0', h[2], 1.3, 0.75)}
      {curls('M70 30 q3 -3 6 0 M72 46 q3 -3 6 0 M60 12 q3 -3 6 0 M73 60 q3 -3 6 0', h[0], 1.3, 0.9)}
    </>),
  },
  spaceBuns: {
    back: `${circ(29, 19, 9)}${circ(71, 19, 9)}`,
    front: 'M30 48 C27 31 35 18 50 18 C65 18 73 31 70 48 C69 41 66 35 62 31.5 C57 29.5 53 27 50 23.5 C47 27 43 29.5 38 31.5 C34 35 31 41 30 48Z',
    hl: 'M34 31 Q38 22.5 46 20.5',
    bfx: ({ h }) => curls('M24.5 18 q4.5 -6 9 0 M66.5 18 q4.5 -6 9 0 M27 23 q3 2 6 0', h[2], 1.3, 0.8),
  },
  wavy: {
    back: 'M25 44 C23 23 37 12 52 13 C67 14 77 24 75 44 C77 52 73 58 77 66 C71 73 64 69 63 64 L37 64 C36 69 29 73 23 66 C27 58 23 52 25 44Z',
    front: 'M28 54 C24 34 33 15 51 15 C68 15 76 32 72 54 C71 46 69 39 66 35 C60 35 50 31 44 25 C42 31 36 36 32 41 C30 45 29 50 28 54Z',
    hl: 'M33 30 Q38 19 50 17.5',
    bfx: ({ p }) => <path d="M0 58 L100 58 L100 100 L0 100Z" fill={p.tips} opacity=".85" />,
    over: ({ h, p }) => (<>
      <path d="M29 48 C27 58 27 66 22 76 C27 80 33 78 35 73 C33.5 66 33 58 32.5 50Z" fill={h[0]} />
      <path d="M71 48 C73 58 73 66 78 76 C73 80 67 78 65 73 C66.5 66 67 58 67.5 50Z" fill={h[1]} />
      <path d="M24.6 71 C23.9 72.8 23 74.4 22 76 C27 80 33 78 35 73 C34.6 71.6 34.3 70.2 34 68.6 C31 70.6 27.6 71.4 24.6 71Z" fill={p.tips} />
      <path d="M75.4 71 C76.1 72.8 77 74.4 78 76 C73 80 67 78 65 73 C65.4 71.6 65.7 70.2 66 68.6 C69 70.6 72.4 71.4 75.4 71Z" fill={p.tips} />
      {curls('M30.5 56 Q30 66 26 74', '#f9a8d4', 1.2, 0.7)}
    </>),
  },
  hijab: {
    rule: 'evenodd',
    noInner: true,
    back: 'M22 52 C20 26 34 11 50 11 C66 11 80 26 78 52 C78 64 82 72 90 80 L94 100 L6 100 L10 80 C18 72 22 64 22 52Z',
    front: 'M22 52 C20 26 34 11 50 11 C66 11 80 26 78 52 C78 70 66 84 50 86 C34 84 22 70 22 52Z M33 45 C33 59 40 70 50 71.5 C60 70 67 59 67 45 C67 31 60 25 50 25 C40 25 33 31 33 45Z',
    hl: 'M28 32 Q35 18 49 15',
    fx: ({ h, p }) => (<>
      {curls('M32 42 C32.5 29 40.5 23.8 50 23.8 C59.5 23.8 67.5 29 68 42', p.under, 3)}
      {curls('M29 62 C33 71 40 77 48 79 M71 62 C68 70 63 75 57 78', h[1], 1.2, 0.7)}
    </>),
    bfx: ({ h }) => curls('M20 84 C24 90 26 95 27 100 M80 84 C76 90 74 95 73 100 M40 90 C42 94 43 97 43 100', h[1], 1.2, 0.8),
  },
}

/* ---------- parts ---------- */
function eye(cx, cy, kind, iris, fem, outer, clipId) {
  if (kind === 'closed') {
    return <path d={`M${cx - 4.6} ${cy + 1.2} Q${cx} ${cy - 5} ${cx + 4.6} ${cy + 1.2}`} {...ln('#1d120d', 2.3)} />
  }
  const lid = `M${cx - 5.9} ${cy + 0.3} Q${cx} ${cy - 8.4} ${cx + 5.9} ${cy + 0.3}`
  return (
    <g>
      <path d={`M${cx - 5.6} ${cy} Q${cx} ${cy - 8.2} ${cx + 5.6} ${cy} Q${cx + 5.2} ${cy + 5.8} ${cx} ${cy + 5.8} Q${cx - 5.2} ${cy + 5.8} ${cx - 5.6} ${cy}Z`} fill="#fff" />
      <g clipPath={`url(#${clipId})`}>
        <circle cx={cx} cy={cy + 0.9} r="4.1" fill={iris} />
        <circle cx={cx} cy={cy + 2.3} r="2.7" fill="#fff" opacity=".22" />
        <circle cx={cx} cy={cy + 0.9} r="2" fill="#140b07" />
        <path d={lid} transform="translate(0 1.3)" {...ln('#5a2e1a', 2.4, 0.3)} />
        <circle cx={cx + 1.5} cy={cy - 0.5} r="1.5" fill="#fff" />
        <circle cx={cx - 1.4} cy={cy + 2.7} r=".75" fill="#fff" />
      </g>
      <path d={lid} {...ln('#1d120d', fem ? 2.1 : 1.7)} />
      {fem && <path d={`M${cx + outer * 5.6} ${cy} l${outer * 2.3} -1.7 M${cx + outer * 4.2} ${cy - 2.4} l${outer * 1.6} -1.9`} {...ln('#1d120d', 1.3)} />}
    </g>
  )
}

const BROWS = {
  soft: ['M36 39.5 Q41.5 36.6 46.5 38.4', 'M53.5 38.4 Q58.5 36.6 64 39.5', 2.2],
  bold: ['M35.8 39.6 Q41.5 36.2 46.8 38.2', 'M53.2 38.2 Q58.5 36.2 64.2 39.6', 3],
  raised: ['M36 39.5 Q41.5 36.6 46.5 38.4', 'M53.5 37 Q58.5 32.8 64 36.2', 2.4],
  thin: ['M36.2 39.2 Q41 35.8 46.4 37.6', 'M53.6 37.6 Q59 35.8 63.8 39.2', 1.6],
}

function mouth(kind, fem) {
  const line = fem ? '#a8324f' : '#45160d'
  if (kind === 'grin') {
    return (<g>
      <path d="M43.5 60.5 Q50 69.5 56.5 60.5 Q50 62 43.5 60.5Z" fill="#6b1f2a" />
      <path d="M44.6 61 Q50 62.4 55.4 61 L54.8 62.6 Q50 63.8 45.2 62.6Z" fill="#fff" />
      <ellipse cx="50" cy="65.6" rx="3" ry="1.5" fill="#e2687a" />
    </g>)
  }
  if (kind === 'open') {
    return (<g>
      <path d="M45.5 61 Q50 67.5 54.5 61 Q50 62.2 45.5 61Z" fill="#7a2034" />
      <ellipse cx="50" cy="64.4" rx="2.4" ry="1.2" fill="#f07c90" />
      <path d="M45.5 61 Q50 62.2 54.5 61" {...ln(line, 1.2)} />
    </g>)
  }
  if (kind === 'smirk') return <path d="M45.5 62.5 Q50.5 63.8 55.5 60" {...ln(line, 1.9)} />
  return (<g>
    <path d="M45 61.5 Q50 66 55 61.5" {...ln(line, fem ? 1.9 : 1.8)} />
    {fem && <path d="M47.6 64.8 Q50 65.8 52.4 64.8" {...ln(line, 1, 0.45)} />}
  </g>)
}

function outfit(o, sks, phase) {
  const [c, s] = o.c
  if (phase === 'under') return o.type === 'hoodie' ? <path d="M29 86 C27 69 73 69 71 86 Z" fill={s} /> : null
  const dash = { strokeDasharray: '1.6 1.6' }
  switch (o.type) {
    case 'tee': return <path d="M41.5 74 Q50 84 58.5 74" {...ln(s, 2.6)} />
    case 'top':
    case 'kurti': return (<g>
      <path d="M40.5 74 Q50 89 59.5 74" {...ln(s, 2.4)} />
      <path d="M44 79.5 Q46.5 80.6 48.2 80 M51.8 80 Q53.5 80.6 56 79.5" {...ln(sks, 1, 0.8)} />
      {o.type === 'kurti' && (<>
        <path d="M12 94 C18 84 29 77 40 74 L45 80 C36 84 29 91 25 100 L10 100Z" fill={o.c2} />
        <path d="M12.8 92.5 C19 83 29 77.5 40 74.8 M44 80.5 C36 85 30 92 26.5 100" {...ln('#fde68a', 1.1)} {...dash} />
      </>)}
    </g>)
    case 'kurta': return (<g>
      <path d="M40 71.5 Q50 75 60 71.5 L60.5 77.5 Q50 81 39.5 77.5Z" fill={s} />
      <path d="M39.8 77.3 Q50 80.8 60.2 77.3" {...ln(o.c2, 1.1)} />
      <path d="M50 79.5 L50 100" {...ln(s, 1.4)} />
      {[84.5, 90.5, 96.5].map((y) => <circle key={y} cx="52.2" cy={y} r="1.1" fill={o.c2} />)}
      <path d="M43 84 l1.2 -1.2 l1.2 1.2 M43 89 l1.2 -1.2 l1.2 1.2" {...ln(o.c2, 0.8, 0.8)} />
    </g>)
    case 'shirt': return (<g>
      <path d="M50 81.5 L50 100" {...ln(s, 1)} />
      <circle cx="50" cy="88" r=".9" fill={s} /><circle cx="50" cy="95" r=".9" fill={s} />
      <path d="M41.5 72 L50 81.5 L43.5 85 L37 76Z" fill={o.c2} stroke={s} strokeWidth=".7" />
      <path d="M58.5 72 L50 81.5 L56.5 85 L63 76Z" fill={o.c2} stroke={s} strokeWidth=".7" />
    </g>)
    case 'hoodie': return (<g>
      <path d="M37.5 72 C41 81.5 59 81.5 62.5 72 L67 74.5 C63.5 88 36.5 88 33 74.5Z" fill={c} stroke={s} strokeWidth=".8" />
      <path d="M45.5 82 L44.5 93.5 M54.5 82 L55.5 93.5" {...ln(o.c2, 1.3)} />
      <circle cx="44.5" cy="94.2" r="1.1" fill={o.c2} /><circle cx="55.5" cy="94.2" r="1.1" fill={o.c2} />
    </g>)
    case 'jacket': return (<g>
      <path d="M42 73 L58 73 L57 100 L43 100Z" fill={o.c2} />
      <path d="M42.5 74 Q50 82 57.5 74" {...ln('#000', 2, 0.18)} />
      <path d="M40.5 72.5 L47 94 L44 100 L35.5 79Z" fill={s} />
      <path d="M59.5 72.5 L53 94 L56 100 L64.5 79Z" fill={s} />
    </g>)
    default: return null
  }
}

function earrings(kind, c) {
  return [29.5, 70.5].map((x) => {
    if (kind === 'hoop') return <circle key={x} cx={x} cy="58.8" r="3.6" {...ln(c, 1.4)} />
    if (kind === 'jhumka') {
      return (<g key={x}>
        <path d={`M${x} 54.5 L${x} 57.5`} {...ln(c, 1)} />
        <path d={`M${x - 3.2} 61.5 Q${x} 55 ${x + 3.2} 61.5Z`} fill={c} />
        {[-2.2, 0, 2.2].map((dx) => <circle key={dx} cx={x + dx} cy="63" r=".8" fill={c} />)}
      </g>)
    }
    return (<g key={x}><circle cx={x} cy="55.4" r="1.5" fill={c} /><circle cx={x - 0.5} cy="54.9" r=".5" fill="#fff" /></g>)
  })
}

function glasses(kind, c) {
  if (kind === 'cat') {
    return (<g>
      <path d="M33.6 41.8 L42 42.4 C46.2 42.4 48.6 43.8 48.6 46.8 C48.6 50.8 46 53.4 42 53.4 C38 53.4 35.6 50.8 35.2 47.4 Z" fill="#fff" fillOpacity=".14" stroke={c} strokeWidth="1.9" strokeLinejoin="round" />
      <path d="M66.4 41.8 L58 42.4 C53.8 42.4 51.4 43.8 51.4 46.8 C51.4 50.8 54 53.4 58 53.4 C62 53.4 64.4 50.8 64.8 47.4 Z" fill="#fff" fillOpacity=".14" stroke={c} strokeWidth="1.9" strokeLinejoin="round" />
      <path d="M48.6 46 Q50 44.8 51.4 46 M34.8 45 L30 44.5 M65.2 45 L70 44.5" {...ln(c, 1.5)} />
      <path d="M38 45.5 L40.5 43.5 M54.5 45.5 L57 43.5" {...ln('#fff', 1.1, 0.8)} />
    </g>)
  }
  return (<g>
    <circle cx="41.5" cy="47.5" r="6.8" fill="#fff" fillOpacity=".14" stroke={c} strokeWidth="1.8" />
    <circle cx="58.5" cy="47.5" r="6.8" fill="#fff" fillOpacity=".14" stroke={c} strokeWidth="1.8" />
    <path d="M48.3 47 Q50 45.4 51.7 47 M34.7 46.5 L30 45 M65.3 46.5 L70 45" {...ln(c, 1.6)} />
    <path d="M37.5 44.8 L40 42.8 M54.5 44.8 L57 42.8" {...ln('#fff', 1.1, 0.8)} />
  </g>)
}

function headphones([band, cup]) {
  const arc = 'M24.5 49 C22 6 78 6 75.5 49'
  return (<g>
    <path d={arc} {...ln(band, 4.6)} />
    <path d={arc} transform="translate(0 -1.1)" {...ln('#fff', 1.1, 0.35)} />
    <rect x="19" y="40" width="10.5" height="18" rx="4.5" fill={cup} />
    <rect x="70.5" y="40" width="10.5" height="18" rx="4.5" fill={cup} />
    <rect x="26.5" y="42" width="4" height="14" rx="2" fill={band} />
    <rect x="69.5" y="42" width="4" height="14" rx="2" fill={band} />
    <path d="M21.8 44 L21.8 50 M72.8 44 L72.8 50" {...ln('#fff', 1.4, 0.55)} />
  </g>)
}

function cap([c, s]) {
  return (<g>
    <path d="M27 37.5 C26 20 38 11.5 50 11.5 C62 11.5 74 20 73 37.5 Z" fill={c} stroke={s} strokeWidth=".8" />
    <path d="M50 11.5 C60 11.5 72 18 73 37.5 L62 37.5 C62 24 57 14 50 11.5Z" fill={s} opacity=".55" />
    <path d="M50 12 C44 16 41 26 41 37 M50 12 C56 16 59 26 59 37" {...ln(s, 0.9)} />
    <path d="M34 22 Q40 15 48 14" {...ln('#fff', 1.6, 0.35)} />
    <circle cx="50" cy="12" r="1.8" fill={s} />
    <path d="M48 19 L53 19 L50 24.5 L54 24.5 L46.5 32 L48.8 26.5 L45.5 26.5Z" fill="#fff" />
    <path d="M26 36 C36 31.5 64 31.5 74 36 C79 38 79.5 42.5 73 42.5 C62 39.5 38 39.5 27 42.5 C20.5 42.5 21 38 26 36Z" fill={s} />
    <path d="M30 37 C40 34 60 34 70 37" {...ln('#fff', 1, 0.25)} />
  </g>)
}

function flower(x, y) {
  return (<g>
    {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
      <circle key={a} cx={x + 2.6 * Math.cos((a * Math.PI) / 180)} cy={y + 2.6 * Math.sin((a * Math.PI) / 180)} r="2" fill="#f59e0b" />
    ))}
    <circle cx={x} cy={y} r="1.9" fill="#c2410c" />
    <circle cx={x - 0.6} cy={y - 0.6} r=".6" fill="#fde68a" />
  </g>)
}

/* ---------- the 16 characters ---------- */
const P = {
  a1: { skin: 'light', hair: 'black', style: 'sidepart', iris: '#4a2c1a', brows: 'soft', mouth: 'smile', outfit: { type: 'tee', c: ['#fb923c', '#e2690f'] }, bg: ['#a5dcff', '#2563eb'] },
  a2: { skin: 'brown', hair: 'dark', style: 'curlyTop', iris: '#3a2112', brows: 'bold', mouth: 'grin', outfit: { type: 'hoodie', c: ['#facc15', '#d4a20a'], c2: '#ffffff' }, phones: ['#1f2937', '#22d3ee'], bg: ['#e2c6ff', '#7c3aed'] },
  a3: { skin: 'wheat', hair: 'blue', style: 'spiky', eyes: 'wink', iris: '#3a2112', brows: 'raised', mouth: 'smirk', outfit: { type: 'jacket', c: ['#1e293b', '#0b1220'], c2: '#ef4444' }, bg: ['#fff4a8', '#e3a008'] },
  a4: { skin: 'tan', hair: 'dark', style: 'swept', beard: 'full', iris: '#3a2112', brows: 'bold', mouth: 'smile', outfit: { type: 'kurta', c: ['#be185d', '#8a1042'], c2: '#fbbf24' }, bg: ['#a7f3e4', '#0f8f84'] },
  a5: { skin: 'fair', hair: 'brown', style: 'messy', glasses: ['round', '#1f2937'], iris: '#5b3a1e', brows: 'soft', mouth: 'smile', outfit: { type: 'shirt', c: ['#93c5fd', '#5b9be8'], c2: '#ffffff' }, bg: ['#bdf6d2', '#16a34a'] },
  a6: { skin: 'deep', hair: 'black', style: 'capShort', cap: ['#ef4444', '#b91c1c'], beard: 'goatee', iris: '#2a170c', brows: 'bold', mouth: 'smirk', outfit: { type: 'tee', c: ['#2b3a52', '#18222f'] }, bg: ['#b8f3ff', '#0891b2'] },
  a7: { skin: 'wheat', hair: 'black', style: 'topknot', beard: 'handlebar', ear: ['stud', '#e5e7eb'], iris: '#3a2112', brows: 'bold', mouth: 'smile', outfit: { type: 'tee', c: ['#10b981', '#058a62'] }, bg: ['#cdd5ff', '#4338ca'] },
  a8: { skin: 'brown', hair: 'black', style: 'buzz', eyes: 'happy', brows: 'soft', mouth: 'grin', outfit: { type: 'jacket', c: ['#0f766e', '#0a554f'], c2: '#fde047' }, bg: ['#ffe5a0', '#ee8a00'] },
  a9: { fem: true, skin: 'tan', hair: 'black', style: 'longStraight', bindi: '#dc2626', ear: ['jhumka', '#f5b70a'], iris: '#3a2112', brows: 'thin', mouth: 'smile', outfit: { type: 'kurti', c: ['#14b8a6', '#0b8c7f'], c2: '#f59e0b' }, bg: ['#ffd3de', '#e11d48'] },
  a10: { fem: true, skin: 'fair', hair: 'dark', style: 'bun', tie: '#f472b6', glasses: ['cat', '#7c3aed'], iris: '#5b3a1e', brows: 'thin', mouth: 'smile', outfit: { type: 'top', c: ['#f9a8d4', '#e46fae'] }, bg: ['#c9f8de', '#10b981'] },
  a11: { fem: true, skin: 'brown', hair: 'black', style: 'braid', flower: true, nose: '#fde68a', ear: ['stud', '#fbbf24'], iris: '#2a170c', brows: 'thin', mouth: 'smile', outfit: { type: 'kurta', c: ['#8b5cf6', '#6a3be0'], c2: '#fbbf24' }, bg: ['#ffdcbc', '#ea580c'] },
  a12: { fem: true, skin: 'light', hair: 'dark', style: 'bob', ear: ['hoop', '#fbbf24'], eyes: 'wink', iris: '#5b3a1e', brows: 'thin', mouth: 'open', outfit: { type: 'hoodie', c: ['#22d3ee', '#0aa3c4'], c2: '#ffffff' }, bg: ['#f0d9ff', '#9333ea'] },
  a13: { fem: true, skin: 'deep', hair: 'black', style: 'curlyBig', phones: ['#f8fafc', '#ec4899'], iris: '#2a170c', brows: 'thin', mouth: 'open', outfit: { type: 'tee', c: ['#6366f1', '#4338ca'] }, bg: ['#e7fbb5', '#65a30d'] },
  a14: { fem: true, skin: 'wheat', hair: 'black', style: 'spaceBuns', ear: ['stud', '#f472b6'], eyes: 'happy', brows: 'thin', mouth: 'open', outfit: { type: 'top', c: ['#38bdf8', '#0b94d0'] }, bg: ['#ffd2d2', '#dc2626'] },
  a15: { fem: true, skin: 'light', hair: 'plum', style: 'wavy', tips: '#ec4899', ear: ['stud', '#e5e7eb'], iris: '#4a3020', brows: 'thin', mouth: 'smirk', outfit: { type: 'jacket', c: ['#1f2937', '#0d131c'], c2: '#f8fafc' }, bg: ['#b4bcff', '#1e1b4b'] },
  a16: { fem: true, skin: 'tan', hair: 'teal', style: 'hijab', under: '#fff4d6', iris: '#3a2112', brows: 'thin', mouth: 'smile', outfit: { type: 'none', c: ['#000', '#000'] }, bg: ['#fbd6ff', '#c026d3'] },
}

function portrait(p, u) {
  const [sk, sks] = SKIN[p.skin]
  const h = HAIRC[p.hair]
  const st = HAIR[p.style]
  const fem = !!p.fem
  const face = fem ? FACE_F : FACE_M
  const hij = p.style === 'hijab'
  const ctx = { h, p, sk, sks }
  const url = (k) => `url(#${u}${k})`
  const eyes = p.eyes || 'open'
  const mouthDy = p.beard === 'full' || p.beard === 'handlebar' ? 1.5 : 0
  const neck = NECK[p.outfit.type === 'kurta' ? 'band' : p.outfit.type === 'top' || p.outfit.type === 'kurti' ? 'scoop' : 'tee']
  const sclera = (cx, cy) => `M${cx - 5.6} ${cy} Q${cx} ${cy - 8.2} ${cx + 5.6} ${cy} Q${cx + 5.2} ${cy + 5.8} ${cx} ${cy + 5.8} Q${cx - 5.2} ${cy + 5.8} ${cx - 5.6} ${cy}Z`
  const brows = BROWS[p.brows]
  return (
    <>
      <defs>
        <radialGradient id={`${u}bg`} cx="36%" cy="28%" r="80%">
          <stop offset="0" stopColor={p.bg[0]} />
          <stop offset="1" stopColor={p.bg[1]} />
        </radialGradient>
        <clipPath id={`${u}c`}><circle cx="50" cy="50" r="50" /></clipPath>
        <clipPath id={`${u}f`}><path d={face} /></clipPath>
        <clipPath id={`${u}h`}><path d={st.front} clipRule={st.rule} /></clipPath>
        {st.back && <clipPath id={`${u}b`}><path d={st.back} /></clipPath>}
        <clipPath id={`${u}y`}><path d={BODY} /></clipPath>
        <clipPath id={`${u}el`}><path d={sclera(41.5, 47.5)} /></clipPath>
        <clipPath id={`${u}er`}><path d={sclera(58.5, 47.5)} /></clipPath>
      </defs>
      <g clipPath={url('c')}>
        <rect width="100" height="100" fill={url('bg')} />
        <circle cx="50" cy="46" r="33" fill="#fff" opacity=".16" />
        <circle cx="50" cy="46" r="42" fill="none" stroke="#fff" strokeOpacity=".1" strokeWidth="3" />

        {st.back && (<g>
          <path d={st.back} fill={h[0]} />
          <g clipPath={url('b')}>
            <path d={HAIR_SH} fill={h[1]} opacity=".7" />
            {!st.noInner && <ellipse cx="50" cy="70" rx="17" ry="18" fill={h[1]} />}
            {st.bfx && st.bfx(ctx)}
          </g>
          {st.after && st.after(ctx)}
        </g>)}

        {!hij && (<g>
          <path d={BODY} fill={p.outfit.c[0]} />
          <g clipPath={url('y')}>
            <path d={BODY_SH} fill={p.outfit.c[1]} />
            <ellipse cx="26" cy="86" rx="9" ry="4" fill="#fff" opacity=".16" />
          </g>
          {outfit(p.outfit, sks, 'under')}
          <path d={neck} fill={sk} />
          <path d="M42 62 L58 62 L58 70 Q50 76 42 70Z M55 62 L58 62 L58 74 L55.5 75Z" fill={sks} />
          {outfit(p.outfit, sks, 'over')}
        </g>)}

        {st.over && st.over(ctx)}

        {!hij && (<g>
          <path d={EAR_L} fill={sk} /><path d={EAR_R} fill={sks} />
          <path d="M29.4 45 Q27.6 48.5 30.2 51.6" {...ln(sks, 1.2)} />
          <path d="M70.6 45 Q72.4 48.5 69.8 51.6" {...ln('#000', 1.2, 0.18)} />
          {p.ear && earrings(p.ear[0], p.ear[1])}
        </g>)}

        <path d={face} fill={sk} />
        <g clipPath={url('f')}>
          <path d={FACE_SH} fill={sks} opacity=".6" />
          <path d={st.front} transform="translate(1.2 2.6)" fill={sks} fillRule={st.rule} />
          {p.cap && <path d="M26 42.5 C38 39.5 62 39.5 74 42.5 L74 46.5 C62 43.5 38 43.5 26 46.5Z" fill={sks} />}
          <ellipse cx="39" cy="33" rx="7" ry="3" fill="#fff" opacity=".18" />
        </g>
        <path d={face} {...ln(sks, 0.9, 0.8)} />
        <ellipse cx="37.5" cy="56.5" rx="3.6" ry="2" fill="#ff6f80" opacity={fem ? 0.32 : 0.16} />
        <ellipse cx="62.5" cy="56.5" rx="3.6" ry="2" fill="#ff6f80" opacity={fem ? 0.32 : 0.16} />
        <path d="M48 55.6 Q50 57 52.2 55.4" {...ln(sks, 1.4)} />
        <path d="M50.4 49.5 L50.8 53" {...ln('#fff', 1, 0.35)} />

        {p.beard === 'full' && (<g>
          <path d={BEARD} fill={h[0]} />
          {curls('M35 59 Q39 66 45 70 M65 59 Q61 66 55 70', h[2], 1.1, 0.55)}
        </g>)}
        {p.beard === 'goatee' && (<g>
          <path d={BEARD} fill={h[0]} opacity=".22" />
          <path d="M46 67.5 Q50 66.2 54 67.5 Q53.2 71.2 50 71.6 Q46.8 71.2 46 67.5Z" fill={h[0]} />
        </g>)}

        {eye(41.5, 47.5, eyes === 'happy' ? 'closed' : 'open', p.iris, fem, -1, `${u}el`)}
        {eye(58.5, 47.5, eyes === 'open' ? 'open' : 'closed', p.iris, fem, 1, `${u}er`)}
        <path d={brows[0]} {...ln(h[0] === HAIRC.teal[0] ? '#2a1a12' : h[0], brows[2])} />
        <path d={brows[1]} {...ln(h[0] === HAIRC.teal[0] ? '#2a1a12' : h[0], brows[2])} />
        <g transform={`translate(0 ${mouthDy})`}>{mouth(p.mouth, fem)}</g>
        {p.beard === 'full' && <path d={MOUSTACHE} fill={h[0]} />}
        {p.beard === 'handlebar' && <path d={HANDLEBAR} fill={h[0]} />}

        <path d={st.front} fill={h[0]} fillRule={st.rule} />
        <g clipPath={url('h')}>
          <path d={HAIR_SH} fill={h[1]} opacity=".7" />
          {st.fx && st.fx(ctx)}
          {st.hl && <path d={st.hl} {...ln(h[2], 2.4, 0.8)} />}
        </g>
        <path d={st.front} fillRule={st.rule} {...ln(h[1], 0.8, 0.9)} />

        {p.cap && cap(p.cap)}
        {p.bindi && (<g><circle cx="50" cy="40" r="1.5" fill={p.bindi} /><circle cx="49.6" cy="39.6" r=".45" fill="#fff" opacity=".8" /></g>)}
        {p.nose && <circle cx="46.6" cy="55" r=".95" fill={p.nose} stroke="#b45309" strokeWidth=".3" />}
        {p.flower && flower(32.5, 29.5)}
        {p.glasses && glasses(p.glasses[0], p.glasses[1])}
        {p.phones && headphones(p.phones)}
        {hij && (<g><circle cx="64" cy="80" r="2.3" fill="#fbbf24" /><circle cx="63.3" cy="79.3" r=".7" fill="#fff" /></g>)}

        <circle cx="50" cy="50" r="49.2" fill="none" stroke="#fff" strokeOpacity=".22" strokeWidth="1.6" />
      </g>
    </>
  )
}

/* ---------- fallback for old emoji / name avatars ---------- */
function firstGrapheme(s) {
  if (!s) return ''
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    const first = new Intl.Segmenter().segment(s)[Symbol.iterator]().next()
    return first.value ? first.value.segment : ''
  }
  return Array.from(s)[0] || ''
}

function fallback(id, u) {
  const s = typeof id === 'string' ? id.trim() : ''
  let hue = 230
  for (const ch of s) hue = (hue * 31 + ch.codePointAt(0)) % 360
  const g = firstGrapheme(s)
  const emoji = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(g)
  const txt = emoji ? g : g.toUpperCase()
  return (
    <>
      <defs>
        <radialGradient id={`${u}fb`} cx="36%" cy="28%" r="80%">
          <stop offset="0" stopColor={`hsl(${hue}, 85%, 74%)`} />
          <stop offset="1" stopColor={`hsl(${hue}, 62%, 42%)`} />
        </radialGradient>
      </defs>
      <circle cx="50" cy="50" r="50" fill={`url(#${u}fb)`} />
      {txt ? (
        <text x="50" y="53" textAnchor="middle" dominantBaseline="central" fontSize={emoji ? 56 : 48} fontWeight="800" fill="#fff"
          fontFamily="system-ui, 'Segoe UI Emoji', 'Apple Color Emoji', 'Noto Color Emoji', sans-serif">{txt}</text>
      ) : (
        <g fill="#fff" opacity=".9"><circle cx="50" cy="40" r="15" /><path d="M20 88 C20 68 34 60 50 60 C66 60 80 68 80 88Z" /></g>
      )}
      <circle cx="50" cy="50" r="49.2" fill="none" stroke="#fff" strokeOpacity=".22" strokeWidth="1.6" />
    </>
  )
}

export default function Avatar({ id, size = 48, ring, className }) {
  const u = `av${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const p = typeof id === 'string' && Object.prototype.hasOwnProperty.call(P, id) ? P[id] : null
  const rw = ring ? ((size >= 64 ? 3 : 2) * 100) / size : 0
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      className={className}
      role="img"
      aria-label={p ? AVATAR_NAMES[id] : 'Player avatar'}
      style={{ display: 'block', flexShrink: 0, borderRadius: '50%' }}
    >
      {p ? portrait(p, u) : fallback(id, u)}
      {ring && <circle cx="50" cy="50" r={50 - rw / 2} fill="none" stroke={ring} strokeWidth={rw} />}
    </svg>
  )
}
