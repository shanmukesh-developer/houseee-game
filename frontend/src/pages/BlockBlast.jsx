import React, { useState, useEffect, useContext, useRef, useCallback, useMemo } from 'react';
import { AppContext } from '../context/AppContext';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, RotateCcw, Crown } from 'lucide-react';
import { playSound } from '../utils/audio';
import { reportGame } from '../utils/rewards';
import { comboSound, burst, popText, praise } from '../utils/rush';

// Glossy jewel look shared by board, tray and dragged piece.
const jewel = (color, size) => {
    const b = Math.max(2, Math.round(size * 0.1));
    return {
        background: `linear-gradient(160deg, color-mix(in srgb, ${color} 88%, #fff) 0%, ${color} 45%, color-mix(in srgb, ${color} 90%, #000) 100%)`,
        boxShadow: `inset ${b}px ${b}px 0 rgba(255,255,255,0.32), inset -${b}px -${b}px 0 rgba(0,0,0,0.26), 0 1px 2px rgba(0,0,0,0.35)`,
        borderRadius: Math.max(3, size * 0.1),
    };
};

const SHAPES = [
    { shape: [[1]], color: '#ff4d5e' },
    { shape: [[1, 1]], color: '#ff9f1c' },
    { shape: [[1, 1, 1]], color: '#ffd60a' },
    { shape: [[1, 1, 1, 1]], color: '#2ec46d' },
    { shape: [[1, 1, 1, 1, 1]], color: '#1fc8e3' },
    { shape: [[1], [1]], color: '#ff9f1c' },
    { shape: [[1], [1], [1]], color: '#ffd60a' },
    { shape: [[1], [1], [1], [1]], color: '#2ec46d' },
    { shape: [[1], [1], [1], [1], [1]], color: '#1fc8e3' },
    { shape: [[1, 1], [1, 1]], color: '#3d7bff' },
    { shape: [[1, 1, 1], [1, 1, 1], [1, 1, 1]], color: '#6a5cff' },
    { shape: [[1, 0], [1, 1]], color: '#a35cff' },
    { shape: [[0, 1], [1, 1]], color: '#a35cff' },
    { shape: [[1, 1], [1, 0]], color: '#a35cff' },
    { shape: [[1, 1], [0, 1]], color: '#a35cff' },
    { shape: [[1, 0, 0], [1, 0, 0], [1, 1, 1]], color: '#ff5fa2' },
    { shape: [[0, 0, 1], [0, 0, 1], [1, 1, 1]], color: '#ff5fa2' },
    { shape: [[1, 1, 1], [1, 0, 0], [1, 0, 0]], color: '#ff5fa2' },
    { shape: [[1, 1, 1], [0, 0, 1], [0, 0, 1]], color: '#ff5fa2' },
    { shape: [[0, 1, 0], [1, 1, 1]], color: '#19b5fe' },
    { shape: [[1, 1, 1], [0, 1, 0]], color: '#19b5fe' },
    { shape: [[1, 0], [1, 1], [1, 0]], color: '#19b5fe' },
    { shape: [[0, 1], [1, 1], [0, 1]], color: '#19b5fe' }
];

const BOARD_SIZE = 8;
const GAP = 3; // gap between cells in px
const HS_KEY = 'blockblast_highscore';
const createEmptyBoard = () => Array(BOARD_SIZE).fill(null).map(() => Array(BOARD_SIZE).fill(null));
const START_COLORS = ['#ff9f1c', '#3d7bff', '#2ec46d', '#a35cff', '#ff4d5e'];
// A random half-built board so line clears are possible from the first move.
const createStartBoard = () => {
    for (let attempt = 0; attempt < 40; attempt++) {
        const b = createEmptyBoard();
        const main = START_COLORS[Math.floor(Math.random() * START_COLORS.length)];
        const accent = START_COLORS.filter(c => c !== main)[Math.floor(Math.random() * (START_COLORS.length - 1))];
        // each row gets a set number of blocks laid in runs — denser at the bottom, never a full line
        for (let r = 0; r < BOARD_SIZE; r++) {
            const want = Math.min(BOARD_SIZE - 1, Math.round((0.1 + 0.7 * (r / (BOARD_SIZE - 1))) * BOARD_SIZE + (Math.random() * 2 - 1)));
            let placed = 0, guard = 0;
            while (placed < want && guard++ < 50) {
                const len = 1 + Math.floor(Math.random() * 3);
                const c0 = Math.floor(Math.random() * BOARD_SIZE);
                const runColor = Math.random() < 0.3 ? (Math.random() < 0.5 ? main : accent) : START_COLORS[Math.floor(Math.random() * START_COLORS.length)];
                for (let c = c0; c < Math.min(BOARD_SIZE, c0 + len) && placed < want; c++) {
                    if (!b[r][c]) { b[r][c] = runColor; placed++; }
                }
            }
        }
        // break any full column
        for (let c = 0; c < BOARD_SIZE; c++) if (b.every(row => row[c])) b[Math.floor(Math.random() * 3)][c] = null;
        const fullRow = b.some(row => row.every(Boolean));
        const fullCol = Array.from({ length: BOARD_SIZE }, (_, c) => b.every(row => row[c])).some(Boolean);
        const nearly = b.filter(row => row.filter(Boolean).length >= 6).length; // rows one/two short of clearing
        if (!fullRow && !fullCol && nearly >= 1) return b;
    }
    return createEmptyBoard();
};

// How good is placing this shape on this board for clearing lines?
function shapeLineScore(shape, board) {
    let best = 0;
    for (let sr = 0; sr <= BOARD_SIZE - shape.length; sr++) {
        for (let sc = 0; sc <= BOARD_SIZE - shape[0].length; sc++) {
            let ok = true;
            for (let r = 0; r < shape.length && ok; r++)
                for (let c = 0; c < shape[r].length && ok; c++)
                    if (shape[r][c] === 1 && board[sr + r][sc + c] !== null) ok = false;
            if (!ok) continue;
            let score = 0;
            // Simulate placement
            for (let r = 0; r < BOARD_SIZE; r++) {
                let rowCount = board[r].filter(v => v !== null).length;
                for (let c = 0; c < shape[0].length; c++)
                    if (sr === r && sc <= c && c < sc + shape[0].length && shape[r - sr]?.[c - sc] === 1) rowCount++;
                if (rowCount === BOARD_SIZE) score += 120;
                else if (rowCount >= 6) score += rowCount * 4;
            }
            for (let c = 0; c < BOARD_SIZE; c++) {
                let colCount = board.filter(row => row[c] !== null).length;
                for (let r = 0; r < shape.length; r++)
                    if (sc === c && sr <= r && r < sr + shape.length && shape[r - sr]?.[c - sc] === 1) colCount++;
                if (colCount === BOARD_SIZE) score += 120;
                else if (colCount >= 6) score += colCount * 4;
            }
            if (score > best) best = score;
        }
    }
    return best;
}

export default function BlockBlast() {
    const { user, setRoomCode, setGameType } = useContext(AppContext);
    const navigate = useNavigate();

    // ── Core game state ──────────────────────────────────────
    const [board, setBoard] = useState(createStartBoard);
    const [score, setScore] = useState(0);
    const [highScore, setHighScore] = useState(() => parseInt(localStorage.getItem(HS_KEY) || '0', 10));
    const [blocks, setBlocks] = useState([]);
    const [clearingCells, setClearingCells] = useState([]);
    const [shake, setShake] = useState(false);
    const [comboMsg, setComboMsg] = useState(null);
    const [nudge, setNudge] = useState(null);
    const [bursts, setBursts] = useState([]);   // flying shards on line clear
    const [popups, setPopups] = useState([]);   // "+120" floating scores
    const streakRef = useRef(0);                // consecutive moves that cleared lines

    // ── Drag state — index is React state (triggers render once), XY is ref ──
    const [draggingIndex, setDraggingIndex] = useState(null);
    const [hoverPos, setHoverPos] = useState(null);
    const ptrRef = useRef({ x: 0, y: 0 });
    const ghostRef = useRef(null);
    const boardRef = useRef(null);
    const cellSzRef = useRef(48);
    const prevHoverRef = useRef(null);
    const boardRectCache = useRef(null); // cached on drag start, avoids getBCR every frame

    // ── Size the grid from the screen (never wider than the phone) ──
    const fitCell = () => {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        // side gutters 16px each + board padding (GAP*2 each side) + border
        const byWidth = (vw - 20 - GAP * 4 - 2 - GAP * (BOARD_SIZE - 1)) / BOARD_SIZE;
        // leave room for header (~80px) and tray (~140px)
        const byHeight = (vh - 300 - GAP * 4 - GAP * (BOARD_SIZE - 1)) / BOARD_SIZE;
        return Math.max(24, Math.min(60, Math.floor(Math.min(byWidth, byHeight))));
    };
    const [cellSize, setCellSize] = useState(fitCell);
    const [over, setOver] = useState(null);           // game over card
    const rescueRef = useRef(false);                  // one free rescue per game
    const startBestRef = useRef(parseInt(localStorage.getItem(HS_KEY) || '0', 10));
    const scoreRef = useRef(0);
    scoreRef.current = score;
    cellSzRef.current = cellSize;
    useEffect(() => {
        const measure = () => setCellSize(fitCell());
        window.addEventListener('resize', measure);
        return () => window.removeEventListener('resize', measure);
    }, []);

    // ── Placement helpers ─────────────────────────────────────
    const isValid = useCallback((shape, sr, sc, b) => {
        for (let r = 0; r < shape.length; r++)
            for (let c = 0; c < shape[r].length; c++)
                if (shape[r][c] === 1) {
                    const br = sr + r, bc = sc + c;
                    if (br < 0 || br >= BOARD_SIZE || bc < 0 || bc >= BOARD_SIZE) return false;
                    if (b[br][bc] !== null) return false;
                }
        return true;
    }, []);

    const fitsAnywhere = useCallback((shape, b) => {
        for (let r = 0; r < BOARD_SIZE; r++)
            for (let c = 0; c < BOARD_SIZE; c++)
                if (isValid(shape, r, c, b)) return true;
        return false;
    }, [isValid]);

    // ── Block generation ──────────────────────────────────────
    const generateBlocks = useCallback((b) => {
        const shuffled = [...SHAPES].sort(() => Math.random() - 0.5);
        const result = [];
        for (let i = 0; i < 3; i++) {
            const fittable = shuffled.filter(s => fitsAnywhere(s.shape, b));
            let picked;
            if (fittable.length > 0) {
                const scored = fittable
                    .map(s => ({ s, v: shapeLineScore(s.shape, b) }))
                    .sort((a, z) => z.v - a.v);
                // early on: only the 4 most helpful shapes; every 1,500 points one more shape joins the pool
                const pool = 4 + Math.floor((scoreRef.current || 0) / 1500);
                const topN = scored.slice(0, Math.min(pool, scored.length));
                picked = topN[Math.floor(Math.random() * topN.length)].s;
            } else {
                picked = SHAPES[0]; // single cell fallback
            }
            result.push({ ...picked, id: `${Date.now()}-${i}-${Math.random()}`, isUsed: false });
        }
        setBlocks(result);
    }, [fitsAnywhere]);

    useEffect(() => {
        if (blocks.length === 0) generateBlocks(board);
    }, [blocks, board, generateBlocks]);

    // ── Stuck detection ───────────────────────────────────────
    useEffect(() => {
        if (!blocks.length) return;
        const available = blocks.filter(b => !b.isUsed);
        if (!available.length) { generateBlocks(board); return; }
        const stuck = !available.some(b => fitsAnywhere(b.shape, board));
        if (stuck && rescueRef.current) {
            // second time stuck → game over
            const sc = scoreRef.current;
            const newBest = sc > startBestRef.current;
            setOver({ score: sc, best: Math.max(sc, startBestRef.current), newBest });
            reportGame(newBest ? 'best' : 'lose', { bonus: Math.min(90, Math.floor(sc / 150)) });
            playSound(newBest ? 'win' : 'lose');
            return;
        }
        if (stuck) {
            rescueRef.current = true;
            setNudge('🛟 Rescue pieces! One last chance');
            setTimeout(() => setNudge(null), 2500);
            const tiny = SHAPES.filter(s => s.shape.flat().filter(v => v).length <= 2);
            const picks = tiny.sort(() => Math.random() - 0.5).slice(0, 3);
            setBlocks(picks.map((s, i) => ({ ...s, id: `fallback-${Date.now()}-${i}`, isUsed: false })));
        }
    }, [board, blocks, fitsAnywhere, generateBlocks]);

    // ── Place block on board ──────────────────────────────────
    const placeBlock = useCallback((block, blockIdx, sr, sc) => {
        setBoard(prevBoard => {
            const nb = prevBoard.map(r => [...r]);
            block.shape.forEach((row, r) =>
                row.forEach((c, cc) => { if (c === 1) nb[sr + r][sc + cc] = block.color; })
            );

            // Mark block as used
            setBlocks(prev => prev.map((b, i) => i === blockIdx ? { ...b, isUsed: true } : b));

            const rowsToClear = [];
            const colsToClear = [];
            for (let r = 0; r < BOARD_SIZE; r++)
                if (nb[r].every(v => v !== null)) rowsToClear.push(r);
            for (let c = 0; c < BOARD_SIZE; c++)
                if (nb.every(row => row[c] !== null)) colsToClear.push(c);

            const lines = rowsToClear.length + colsToClear.length;
            const cellCount = block.shape.flat().filter(v => v).length;
            let pts = 10 + cellCount * 5;
            const popAt = { x: sc + block.shape[0].length / 2, y: sr + block.shape.length / 2 };

            if (lines > 0) {
                streakRef.current += 1;
                const streak = streakRef.current;
                pts += lines * 100 + (lines > 1 ? 50 * lines : 0);
                pts = Math.round(pts * (1 + (streak - 1) * 0.5));
                const msg = lines >= 4 ? 'UNBELIEVABLE!' : lines === 3 ? 'AMAZING!' : lines === 2 ? 'EXCELLENT!' : streak > 1 ? 'NICE!' : 'GOOD!';
                setComboMsg({ text: msg, streak, id: Date.now() });
                playSound(lines >= 2 || streak >= 3 ? 'combo' : 'clear', { shakeScreen: false });
                comboSound(streak + lines - 1);
                {
                    const br = boardRef.current?.getBoundingClientRect();
                    if (br) {
                        const cs = br.width / BOARD_SIZE;
                        rowsToClear.forEach(r => burst(br.left + br.width / 2, br.top + (r + 0.5) * cs, { count: 14 + lines * 4, spread: br.width * 0.55, colors: [block.color, '#fde047', '#fff'] }));
                        colsToClear.forEach(c => burst(br.left + (c + 0.5) * cs, br.top + br.height / 2, { count: 14 + lines * 4, spread: br.height * 0.55, colors: [block.color, '#fde047', '#fff'] }));
                        if (streak >= 3) popText(`${praise(streak)} ×${streak}`, { y: br.top - 10, size: 34, tone: streak >= 5 ? 'pink' : 'gold' });
                    }
                }
                // ALL CLEAR: nothing left on the board after this clear
                {
                    const after = nb.map(r => [...r]);
                    rowsToClear.forEach(r => { for (let c = 0; c < BOARD_SIZE; c++) after[r][c] = null; });
                    colsToClear.forEach(c => { for (let r = 0; r < BOARD_SIZE; r++) after[r][c] = null; });
                    if (after.every(row => row.every(v => v === null))) {
                        pts += 1000;
                        setTimeout(() => { popText('ALL CLEAR! +1000', { size: 44, tone: 'cyan', duration: 1.6 }); burst(window.innerWidth / 2, window.innerHeight * 0.45, { count: 40, spread: 220 }); comboSound(10); }, 300);
                    }
                }
                if (lines >= 3) setShake(true);
                setTimeout(() => { setShake(false); setComboMsg(null); }, 1300);

                const animSet = new Set();
                rowsToClear.forEach(r => { for (let c = 0; c < BOARD_SIZE; c++) animSet.add(`${r}-${c}`); });
                colsToClear.forEach(c => { for (let r = 0; r < BOARD_SIZE; r++) animSet.add(`${r}-${c}`); });
                setClearingCells([...animSet]);

                // shards: 2 per cleared cell, coloured like the cell
                const shards = [];
                animSet.forEach(key => {
                    const [r, c] = key.split('-').map(Number);
                    const color = nb[r][c] || block.color;
                    for (let k = 0; k < 2; k++) {
                        const ang = Math.random() * Math.PI * 2;
                        const dist = 30 + Math.random() * 70;
                        shards.push({ id: `${key}-${k}-${Math.random()}`, r, c, color, dx: Math.cos(ang) * dist, dy: Math.sin(ang) * dist - 30, rot: (Math.random() - 0.5) * 540 });
                    }
                });
                setBursts(shards);
                setTimeout(() => setBursts([]), 750);
                setPopups(p => [...p, { id: Date.now() + Math.random(), ...popAt, text: `+${pts}`, big: true }]);

                // Update score & HS
                setScore(prev => {
                    const next = prev + pts;
                    const hs = parseInt(localStorage.getItem(HS_KEY) || '0', 10);
                    if (next > hs) {
                        if (prev <= startBestRef.current && next > startBestRef.current && startBestRef.current > 0) setTimeout(() => { popText('NEW BEST!', { size: 48, tone: 'pink', duration: 1.5 }); burst(window.innerWidth / 2, 110, { count: 30 }); }, 450);
                        localStorage.setItem(HS_KEY, String(next)); setHighScore(next);
                    }
                    return next;
                });

                // Delay board clear for animation
                setTimeout(() => {
                    setBoard(b2 => {
                        const cleared = b2.map(r => [...r]);
                        rowsToClear.forEach(r => { for (let c = 0; c < BOARD_SIZE; c++) cleared[r][c] = null; });
                        colsToClear.forEach(c => { for (let r = 0; r < BOARD_SIZE; r++) cleared[r][c] = null; });
                        return cleared;
                    });
                    setClearingCells([]);
                }, 280);

                return nb; // show placed block before clearing
            }

            streakRef.current = 0;
            playSound('place', { shakeScreen: false });
            // near-miss: a row or column now needs just one more block
            {
                const oneLeft = nb.some(row => row.filter(v => v === null).length === 1) || Array.from({ length: BOARD_SIZE }, (_, c) => nb.filter(row => row[c] === null).length).some(n => n === 1);
                const br = boardRef.current?.getBoundingClientRect();
                if (oneLeft && br && Math.random() < 0.35) popText('1 more block!', { y: br.top - 6, size: 22, tone: 'cyan', duration: 0.9 });
            }
            setPopups(p => [...p, { id: Date.now() + Math.random(), ...popAt, text: `+${pts}`, big: false }]);

            // No lines cleared
            setScore(prev => {
                const next = prev + pts;
                const hs = parseInt(localStorage.getItem(HS_KEY) || '0', 10);
                if (next > hs) { localStorage.setItem(HS_KEY, String(next)); setHighScore(next); }
                return next;
            });
            return nb;
        });
    }, []);

    // ── Ghost positioning helper (pure, reads refs) ───────────
    const computeGhostPos = (px, py, shape) => {
        const cs = cellSzRef.current;
        const bw = shape[0].length * cs + (shape[0].length - 1) * GAP;
        const bh = shape.length * cs + (shape.length - 1) * GAP;
        return { left: px - bw / 2, top: py - bh - 30 };
    };

    const computeSnapPos = (px, py, shape) => {
        if (!boardRef.current) return null;
        const rect = boardRef.current.getBoundingClientRect();
        const cs = cellSzRef.current;
        const bw = shape[0].length * cs + (shape[0].length - 1) * GAP;
        const bh = shape.length * cs + (shape.length - 1) * GAP;
        const relX = (px - bw / 2) - rect.left;
        const relY = (py - bh - 30) - rect.top;
        return { row: Math.round(relY / (cs + GAP)), col: Math.round(relX / (cs + GAP)) };
    };

    // ── Pointer down — start drag ─────────────────────────────
    const handlePointerDown = (e, idx) => {
        if (blocks[idx]?.isUsed) return;
        e.preventDefault();
        document.body.style.overflow = 'hidden';
        // Cache board rect NOW so onMove never calls getBoundingClientRect
        if (boardRef.current) boardRectCache.current = boardRef.current.getBoundingClientRect();
        ptrRef.current = { x: e.clientX, y: e.clientY };
        prevHoverRef.current = null;
        setDraggingIndex(idx);
        setHoverPos(null);
    };

    // ── Global pointer handlers mounted when dragging ─────────
    useEffect(() => {
        if (draggingIndex === null) return;

        const block = blocks[draggingIndex];
        if (!block) return;
        const shape = block.shape;

        const onMove = (e) => {
            const px = e.clientX, py = e.clientY;
            ptrRef.current = { x: px, y: py };

            if (ghostRef.current) {
                const rect = boardRectCache.current;
                const cs = cellSzRef.current;
                const bw = shape[0].length * cs + (shape[0].length - 1) * GAP;
                const bh = shape.length * cs + (shape.length - 1) * GAP;

                // Check snap (using cached rect — no layout read)
                let snapRow = null, snapCol = null, snapped = false;
                if (rect) {
                    const relX = (px - bw / 2) - rect.left;
                    const relY = (py - bh - 30) - rect.top;
                    const row = Math.round(relY / (cs + GAP));
                    const col = Math.round(relX / (cs + GAP));
                    if (isValid(shape, row, col, board)) {
                        snapRow = row; snapCol = col; snapped = true;
                    }
                }

                // Compute final translate target
                let tx, ty;
                if (snapped && rect) {
                    tx = rect.left + snapCol * (cs + GAP);
                    ty = rect.top + snapRow * (cs + GAP);
                } else {
                    tx = px - bw / 2;
                    ty = py - bh - 30;
                }

                // Use translate3d for GPU-composited smooth movement
                // Free movement: no transition (follows finger instantly)
                // Snap: short ease-out so it "clicks" into cell
                ghostRef.current.style.transition = snapped
                    ? 'transform 0.06s ease-out, filter 0.08s'
                    : 'filter 0.08s';
                ghostRef.current.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${snapped ? 1 : 1.08})`;
                ghostRef.current.style.opacity = snapped ? '0.84' : '0.96';
                ghostRef.current.style.filter = snapped
                    ? `drop-shadow(0 0 12px ${block.color}BB)`
                    : 'drop-shadow(0 12px 28px rgba(0,0,0,0.75))';

                // Only update React state when cell changes (grid highlight)
                const prev = prevHoverRef.current;
                const newSnap = snapped ? { row: snapRow, col: snapCol } : null;
                const changed = (!prev && newSnap) || (prev && !newSnap)
                    || (prev && newSnap && (prev.row !== newSnap.row || prev.col !== newSnap.col));
                if (changed) {
                    prevHoverRef.current = newSnap;
                    setHoverPos(newSnap);
                }
            }
        };

        const onUp = (e) => {
            // prevHoverRef always has the latest snap position (updated in onMove via ref, not state)
            const snap = prevHoverRef.current;
            if (snap) {
                placeBlock(block, draggingIndex, snap.row, snap.col);
            }
            setDraggingIndex(null);
            setHoverPos(null);
            prevHoverRef.current = null;
            document.body.style.overflow = '';
        };

        window.addEventListener('pointermove', onMove, { passive: true });
        window.addEventListener('pointerup', onUp);
        return () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
        };
        // Note: hoverPos intentionally omitted — onUp reads prevHoverRef.current instead
    }, [draggingIndex, blocks, board, isValid, placeBlock]);

    // ── Preview clear cells ───────────────────────────────────
    const previewCells = useMemo(() => {
        const set = new Set();
        if (!hoverPos || draggingIndex === null) return set;
        const block = blocks[draggingIndex];
        if (!block) return set;
        const sim = board.map(r => [...r]);
        block.shape.forEach((row, r) =>
            row.forEach((c, cc) => {
                if (c === 1) {
                    const sr = hoverPos.row + r, sc = hoverPos.col + cc;
                    if (sr >= 0 && sr < BOARD_SIZE && sc >= 0 && sc < BOARD_SIZE) sim[sr][sc] = 1;
                }
            })
        );
        for (let r = 0; r < BOARD_SIZE; r++)
            if (sim[r].every(v => v !== null)) for (let c = 0; c < BOARD_SIZE; c++) set.add(`${r}-${c}`);
        for (let c = 0; c < BOARD_SIZE; c++)
            if (sim.every(r => r[c] !== null)) for (let r = 0; r < BOARD_SIZE; r++) set.add(`${r}-${c}`);
        return set;
    }, [hoverPos, draggingIndex, blocks, board]);

    const restartGame = () => {
        setBoard(createStartBoard());
        setScore(0);
        setBlocks([]);
        setDraggingIndex(null);
        setHoverPos(null);
        setClearingCells([]);
        setBursts([]);
        setPopups([]);
        streakRef.current = 0;
        rescueRef.current = false;
        startBestRef.current = parseInt(localStorage.getItem(HS_KEY) || '0', 10);
        setOver(null);
    };
    const leaveRoom = () => { setRoomCode(null); setGameType(null); navigate('/'); };
    if (!user) return null;

    const cs = cellSzRef.current;
    const trayCellSize = Math.max(18, Math.floor(cs * 0.62));
    const draggingBlock = draggingIndex !== null ? blocks[draggingIndex] : null;
    const initGhostPos = draggingBlock
        ? computeGhostPos(ptrRef.current.x, ptrRef.current.y, draggingBlock.shape)
        : { left: -999, top: -999 };

    return (
        <div className="fixed inset-0 flex flex-col text-white select-none overflow-hidden touch-none bg-[linear-gradient(180deg,#3346a0_0%,#2b3b86_45%,#22306e_100%)]">
            {/* Glow BG */}
                        
            {/* Header */}
            <div className="flex-shrink-0 relative z-10 px-4 pt-[max(env(safe-area-inset-top),10px)]">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                        <button onClick={leaveRoom} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Back"><ArrowLeft size={20} /></button>
                        <div className="flex items-center gap-1.5">
                            <Crown size={22} className="text-amber-400 fill-amber-400 drop-shadow" />
                            <span className="text-xl font-black text-amber-300 tabular-nums">{highScore.toLocaleString()}</span>
                        </div>
                    </div>
                    <button onClick={restartGame} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="New game"><RotateCcw size={20} /></button>
                </div>
                <div className="text-center -mt-1">
                    <motion.div key={score} initial={{ scale: 1.12 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 18 }}
                        className="bb-score font-display text-6xl font-black tabular-nums leading-none py-1">
                        {score.toLocaleString()}
                    </motion.div>
                </div>
            </div>

            {/* Board */}
            <motion.div
                className="flex-1 flex items-center justify-center px-4 relative z-10"
                animate={shake ? { x: [-10, 10, -8, 8, 0], y: [-5, 5, -4, 4, 0] } : {}}
                transition={{ duration: 0.32 }}
            >
                <div
                    className="relative rounded-xl bg-[#1a2456] shadow-[0_14px_30px_-12px_rgba(0,0,0,0.7)]"
                    style={{ padding: GAP * 2 }}
                >
                    {/* Nudge */}
                    <AnimatePresence>
                        {nudge && (
                            <motion.div
                                initial={{ opacity: 0, y: -16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -16 }}
                                className="absolute top-3 left-1/2 -translate-x-1/2 z-50 bg-amber-500/90 text-black font-black text-sm px-4 py-2 rounded-xl shadow-2xl backdrop-blur-sm whitespace-nowrap border border-amber-300 pointer-events-none"
                            >{nudge}</motion.div>
                        )}
                    </AnimatePresence>

                    {/* Combo */}
                    <AnimatePresence>
                        {comboMsg && (
                            <motion.div
                                key={comboMsg.id}
                                initial={{ scale: 0.5, opacity: 0, y: 10 }} animate={{ scale: 1, opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }}
                                transition={{ type: 'spring', stiffness: 420, damping: 20 }}
                                className="absolute inset-0 z-50 flex flex-col items-center justify-center pointer-events-none"
                            >
                                <span className="font-display text-[min(36px,9vw)] leading-tight text-center px-4 font-black italic tracking-wide text-transparent bg-clip-text bg-gradient-to-b from-white via-yellow-200 to-amber-400"
                                    style={{ WebkitTextStroke: '1.5px rgba(120,53,15,0.55)', filter: 'drop-shadow(0 3px 0 rgba(0,0,0,0.35))' }}>{comboMsg.text}</span>
                                {comboMsg.streak > 1 && (
                                    <span className="mt-1 px-3 py-0.5 rounded-full bg-gradient-to-r from-fuchsia-500 to-orange-400 text-white font-black text-lg shadow-lg">Combo ×{comboMsg.streak}</span>
                                )}
                            </motion.div>
                        )}
                    </AnimatePresence>

                    {/* Shards + score popups (above the grid) */}
                    <div className="absolute z-40 pointer-events-none" style={{ left: GAP * 2, top: GAP * 2 }}>
                        {bursts.map(b => (
                            <span key={b.id} className="bb-shard absolute" style={{
                                left: b.c * (cs + GAP) + cs * 0.25, top: b.r * (cs + GAP) + cs * 0.25,
                                width: cs * 0.5, height: cs * 0.5, ...jewel(b.color, cs * 0.5),
                                '--dx': `${b.dx}px`, '--dy': `${b.dy}px`, '--rot': `${b.rot}deg`,
                            }} />
                        ))}
                        {popups.map(p => (
                            <motion.span key={p.id}
                                initial={{ opacity: 0, y: 0, scale: 0.6 }} animate={{ opacity: [0, 1, 1, 0], y: -50, scale: 1 }}
                                transition={{ duration: 0.9, ease: 'easeOut' }}
                                onAnimationComplete={() => setPopups(ps => ps.filter(x => x.id !== p.id))}
                                className={`absolute font-display font-black ${p.big ? 'text-2xl text-yellow-300' : 'text-base text-white/90'}`}
                                style={{ left: p.x * (cs + GAP) - 20, top: p.y * (cs + GAP) - 14, textShadow: '0 2px 0 rgba(0,0,0,0.45)' }}
                            >{p.text}</motion.span>
                        ))}
                    </div>

                    {/* Grid cells */}
                    <div
                        ref={boardRef}
                        className="grid"
                        style={{ gridTemplateColumns: `repeat(${BOARD_SIZE}, ${cs}px)`, gridTemplateRows: `repeat(${BOARD_SIZE}, ${cs}px)`, gap: `${GAP}px` }}
                    >
                        {board.map((row, ri) =>
                            row.map((cellColor, ci) => {
                                let hovCol = null;
                                if (hoverPos && draggingIndex !== null) {
                                    const sh = blocks[draggingIndex]?.shape;
                                    const ro = ri - hoverPos.row, co = ci - hoverPos.col;
                                    if (sh && ro >= 0 && ro < sh.length && co >= 0 && co < sh[ro].length && sh[ro][co] === 1 && !cellColor)
                                        hovCol = blocks[draggingIndex].color;
                                }
                                const isClearing = clearingCells.includes(`${ri}-${ci}`);
                                const isPrev = previewCells.has(`${ri}-${ci}`);

                                const fill = hovCol || cellColor;
                                return (
                                    <div key={`${ri}-${ci}`} style={{
                                        width: cs, height: cs,
                                        ...(fill ? jewel(fill, cs) : { borderRadius: Math.max(4, cs * 0.16), background: '#18214f', boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.5)' }),
                                        opacity: isClearing ? 0 : hovCol ? 0.55 : 1,
                                        outline: isPrev ? '2px solid rgba(255,255,255,0.85)' : 'none',
                                        outlineOffset: -2,
                                        filter: isPrev ? 'brightness(1.25)' : 'none',
                                        transform: isClearing ? 'scale(0.3) rotate(25deg)' : 'scale(1)',
                                        transition: isClearing
                                            ? 'transform 0.26s ease-in, opacity 0.26s ease-in'
                                            : 'opacity 0.08s, filter 0.08s',
                                    }} />
                                );
                            })
                        )}
                    </div>
                </div>
            </motion.div>

            {/* Tray */}
            <div className="flex-shrink-0 flex justify-center items-center gap-2 px-2 pt-3 pb-[max(env(safe-area-inset-bottom),16px)] relative z-20">
                {blocks.map((block, idx) => {
                    const isDraggingThis = draggingIndex === idx;
                    // Fit the whole piece inside its 88px slot (5-long pieces were spilling out).
                    const longest = Math.max(block.shape.length, block.shape[0].length);
                    const tc = Math.min(trayCellSize, Math.floor((92 - 2 * (longest - 1)) / longest));
                    if (block.isUsed) return <div key={block.id} style={{ width: 104, height: 104 }} className="opacity-0 flex-shrink-0" />;
                    return (
                        <motion.div
                            key={block.id}
                            initial={{ scale: 0, y: 30, opacity: 0 }}
                            animate={{ scale: isDraggingThis ? 0.0 : 1, opacity: isDraggingThis ? 0 : 1, y: 0 }}
                            transition={{ type: 'spring', stiffness: 420, damping: 28 }}
                            onPointerDown={(e) => handlePointerDown(e, idx)}
                            className="flex items-center justify-center cursor-pointer active:scale-95 transition-transform flex-shrink-0"
                            style={{ width: 104, height: 104, touchAction: 'none' }}
                        >
                            <div className="grid" style={{ gridTemplateColumns: `repeat(${block.shape[0].length}, ${tc}px)`, gridTemplateRows: `repeat(${block.shape.length}, ${tc}px)`, gap: '2px' }}>
                                {block.shape.map((row, r) => row.map((cell, c) => (
                                    <div key={`${r}-${c}`} style={{
                                        width: tc, height: tc,
                                        ...(cell === 1 ? jewel(block.color, tc) : { background: 'transparent' }),
                                    }} />
                                )))}
                            </div>
                        </motion.div>
                    );
                })}
            </div>

            {/* Ghost — positioned at (0,0), moved entirely via translate3d for GPU-composited smoothness */}
            {draggingBlock && (
                <div
                    ref={ghostRef}
                    className="fixed pointer-events-none z-[500]"
                    style={{
                        left: 0,
                        top: 0,
                        transform: `translate3d(${initGhostPos.left}px, ${initGhostPos.top}px, 0) scale(1.08)`,
                        transformOrigin: 'top left',
                        opacity: 0.9,
                        filter: 'drop-shadow(0 16px 32px rgba(0,0,0,0.7))',
                        willChange: 'transform',
                    }}
                >
                    <div className="grid" style={{ gridTemplateColumns: `repeat(${draggingBlock.shape[0].length}, ${cs}px)`, gridTemplateRows: `repeat(${draggingBlock.shape.length}, ${cs}px)`, gap: `${GAP}px` }}>
                        {draggingBlock.shape.map((row, r) => row.map((cell, c) => (
                            <div key={`${r}-${c}`} style={{
                                width: cs, height: cs,
                                ...(cell === 1 ? jewel(draggingBlock.color, cs) : { background: 'transparent' }),
                            }} />
                        )))}
                    </div>
                </div>
            )}
            <AnimatePresence>
                {over && (
                    <motion.div className="fixed inset-0 z-[80] grid place-items-center bg-[#0b1233]/80 px-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                        <motion.div initial={{ scale: 0.8, y: 20 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 18 }}
                            className="w-full max-w-xs rounded-[26px] p-[2px] bg-gradient-to-b from-sky-300 via-indigo-400 to-fuchsia-500 shadow-2xl">
                            <div className="rounded-[24px] bg-gradient-to-b from-[#24346f] to-[#141d45] px-6 py-6 text-center">
                                <div className="text-[11px] font-black tracking-[0.35em] text-sky-200/80">{over.newBest ? 'NEW BEST' : 'NO MORE MOVES'}</div>
                                <div className="mt-2 font-display text-6xl font-black bb-score">{over.score.toLocaleString('en-IN')}</div>
                                <div className="mt-2 flex items-center justify-center gap-1.5 text-sm font-bold text-amber-200"><Crown size={16} className="fill-amber-300 text-amber-400" /> Best {over.best.toLocaleString('en-IN')}</div>
                                <div className="mt-6 flex gap-2">
                                    <button onClick={leaveRoom} className="flex-1 py-3 rounded-2xl font-black bg-white/10 border border-white/15">Home</button>
                                    <button onClick={restartGame} className="flex-[1.5] py-3 rounded-2xl font-display text-lg font-black text-[#1a1033] bg-gradient-to-b from-yellow-200 to-amber-400 shadow-[0_4px_0_#b45309] flex items-center justify-center gap-1.5"><RotateCcw size={18} /> Play again</button>
                                </div>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}
