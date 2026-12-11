import React, { Suspense, lazy, useState, useEffect, useRef } from 'react';
import { ACTIVE_ROOM_KEY } from './utils/activeRoom';
import { BrowserRouter as Router, Routes, Route, useLocation, useNavigate } from 'react-router-dom';
import Intro from './components/Intro';
import RewardBurst from './components/RewardBurst';
import { motion, AnimatePresence } from 'framer-motion';
import { AlertTriangle, Trophy, Coins, House } from 'lucide-react';
import { GAME_NAMES } from './utils/rewards';
import { paysPlayFee, PLAY_FEE, DAILY_COINS } from './utils/wallet';
import Home from './pages/Home';
import { AppContext, socket } from './context/AppContext';
import { playSound } from './utils/audio';

const GameRoom = lazy(() => import('./pages/GameRoom'));
const AdminPanel = lazy(() => import('./pages/AdminPanel'));
const Leaderboard = lazy(() => import('./pages/Leaderboard'));
const Ledger = lazy(() => import('./pages/Ledger'));
const Profile = lazy(() => import('./pages/Profile'));
const TicTacToe = lazy(() => import('./pages/TicTacToe'));
const SOSGame = lazy(() => import('./pages/SOSGame'));
const SnakesLadders = lazy(() => import('./pages/SnakesLadders'));
const Ludo = lazy(() => import('./pages/Ludo'));
const BlockBlast = lazy(() => import('./pages/BlockBlast'));
const BubbleShooter = lazy(() => import('./pages/BubbleShooter'));
const SweetMatch = lazy(() => import('./pages/SweetMatch'));
const Rummy = lazy(() => import('./pages/Rummy'));
const PaddleDuel = lazy(() => import('./pages/PaddleDuel'));
const StarDefender = lazy(() => import('./pages/StarDefender'));
const Tile2048 = lazy(() => import('./pages/Tile2048'));
const RetroSnake = lazy(() => import('./pages/RetroSnake'));
const BrickSmash = lazy(() => import('./pages/BrickSmash'));
const BlockDrop = lazy(() => import('./pages/BlockDrop'));
const DropBall = lazy(() => import('./pages/DropBall'));
const LaneRacer = lazy(() => import('./pages/LaneRacer'));
const SpaceRaid = lazy(() => import('./pages/SpaceRaid'));
const GlowMaze = lazy(() => import('./pages/GlowMaze'));
const PinballBlitz = lazy(() => import('./pages/PinballBlitz'));
const SkyHopper = lazy(() => import('./pages/SkyHopper'));
const PixelRun = lazy(() => import('./pages/PixelRun'));
const MineSweep = lazy(() => import('./pages/MineSweep'));
const Sudoku = lazy(() => import('./pages/Sudoku'));
const MemoryFlip = lazy(() => import('./pages/MemoryFlip'));
const ColorPour = lazy(() => import('./pages/ColorPour'));
const RingSplash = lazy(() => import('./pages/RingSplash'));
const TerritoryWar = lazy(() => import('./pages/TerritoryWar'));
const AgarGame = lazy(() => import('./pages/AgarGame'));
const BattleRoyale = lazy(() => import('./pages/BattleRoyale'));
const BomberGrid = lazy(() => import('./pages/BomberGrid'));
const CoreDefense = lazy(() => import('./pages/CoreDefense'));
const CarArena = lazy(() => import('./pages/CarArena'));
const TruthDare = lazy(() => import('./pages/TruthDare'));
const Moodu = lazy(() => import('./pages/Moodu'));

function RouteFallback() {
  return (
    <div className="fixed inset-0 grid place-items-center bg-[#070b18] text-white" aria-label="Loading game">
      <div className="flex flex-col items-center gap-3">
        <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-violet-500 to-cyan-400 animate-pulse shadow-[0_0_24px_rgba(139,92,246,0.45)]" />
        <span className="text-[11px] font-black uppercase tracking-[0.28em] text-slate-300/80">Loading…</span>
      </div>
    </div>
  );
}

// Smooth screen changes: a soft fade-in wash (pure CSS opacity → runs on the GPU
// compositor, so it stays smooth even while the new screen is still building).
// Out of coins: games need 10 to play. Gentle stop with the time the free coins come back.
function CoinGate({ user }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const broke = !!user && !!GAME_NAMES[pathname] && paysPlayFee(pathname) && Number(user.walletBalance || 0) < PLAY_FEE;
  return (
    <AnimatePresence>
      {broke && (
        <motion.div className="fixed inset-0 z-[350] grid place-items-center bg-[#050816]/85 px-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <motion.div initial={{ scale: 0.85, y: 20 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 22 }}
            className="w-full max-w-xs rounded-3xl p-5 text-center text-white bg-gradient-to-b from-[#2a1d6e] to-[#0d1338] border border-white/15">
            <div className="mx-auto w-14 h-14 rounded-2xl grid place-items-center bg-amber-400/15 text-amber-300"><Coins size={30} /></div>
            <div className="mt-3 font-display font-extrabold text-xl">Out of coins</div>
            <p className="mt-1 text-sm text-slate-300">Every game needs {PLAY_FEE} coins. Your free {DAILY_COINS.toLocaleString('en-IN')} daily coins arrive tomorrow. Wins pay +50!</p>
            <button onClick={() => navigate('/')} className="mt-4 w-full h-12 rounded-2xl font-bold flex items-center justify-center gap-2 bg-gradient-to-b from-amber-300 to-amber-500 text-amber-950"><House size={18} /> Home</button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function RouteCurtain() {
  const { pathname } = useLocation();
  const [first, setFirst] = useState(true);
  useEffect(() => { const t = setTimeout(() => setFirst(false), 50); return () => clearTimeout(t); }, []);
  if (first) return null;
  return <div key={pathname} className="route-curtain" aria-hidden="true" />;
}

function App() {
  const [user, setUser] = useState(() => {
    try {
      const saved = localStorage.getItem('houseee_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const [gameState, setGameState] = useState({
    code: null,
    hostId: null,
    players: [],
    drawnNumbers: [],
    prizePool: 0,
    status: 'waiting',
    isPaused: true,
    winners: {}
  });

  const [myTickets, setMyTickets] = useState([]);
  const [roomCode, setRoomCode] = useState(null);
  const [gameType, setGameType] = useState(null);
  const [introDone, setIntroDone] = useState(false);
  const [toasts, setToasts] = useState([]);
  const pushToast = (t) => {
    const id = Date.now() + Math.random();
    setToasts(list => [...list.slice(-2), { ...t, id }]);
    setTimeout(() => setToasts(list => list.filter(x => x.id !== id)), t.kind === 'error' ? 2800 : 3800);
  };

  // Keep the saved profile in sync on this device.
  useEffect(() => {
    try {
      if (user) localStorage.setItem('houseee_user', JSON.stringify(user));
      else localStorage.removeItem('houseee_user');
    } catch { /* storage unavailable */ }
  }, [user]);

  const roomRef = useRef(null);
  // Tell the server who we are when identity changes or the socket (re)connects.
  const identity = user ? JSON.stringify([user.id, user.name, user.avatar || '', user.clan || '', user.college || '']) : '';
  useEffect(() => {
    if (!identity) return;
    const [id, name, avatar, clan, college] = JSON.parse(identity);
    const hello = () => socket.emit('connectUser', { id, name, avatar, clan, college });
    // After a network blip the socket comes back with a new id and is no longer in the room's
    // broadcast channel — without this the game silently freezes. Re-join the current room.
    const rejoin = () => {
      const code = roomRef.current;
      if (code) socket.emit('joinRoom', { userId: id, roomCode: code, userFallback: { id, name, avatar, clan, college } });
    };
    if (socket.connected) hello();
    const onConnect = () => { hello(); rejoin(); };
    socket.on('connect', onConnect);
    return () => socket.off('connect', onConnect);
  }, [identity]);

  // Remember the room you're in, so after the phone kills the app Home can offer "Rejoin".
  const hadRoom = useRef(false);
  useEffect(() => {
    roomRef.current = roomCode;
    try {
      if (roomCode && gameType) {
        hadRoom.current = true;
        localStorage.setItem(ACTIVE_ROOM_KEY, JSON.stringify({ code: roomCode, type: gameType, at: Date.now() }));
      } else if (hadRoom.current) {
        // left on purpose (a leave button) — nothing to rejoin
        localStorage.removeItem(ACTIVE_ROOM_KEY);
      }
    } catch { /* storage unavailable */ }
  }, [roomCode, gameType]);

  useEffect(() => {
    socket.on('connect', () => {
      console.log('✅ Socket connected successfully!', socket.id);
    });

    socket.on('connect_error', (err) => {
      console.log('❌ Socket connection error:', err.message);
    });

    socket.on('gameStateUpdate', (state) => {
      setGameState(state);
    });

    socket.on('ticketUpdate', (tickets) => {
      // The backend will now send an array of tickets
      setMyTickets(Array.isArray(tickets) ? tickets : [tickets]);
    });

    socket.on('dailyBonus', ({ amount }) => {
      playSound('coin');
      pushToast({ kind: 'coins', title: 'Daily bonus', text: `+${Number(amount).toLocaleString('en-IN')} coins. Come back tomorrow for more!` });
    });

    socket.on('walletUpdate', (newBalance) => {
      setUser(prev => prev ? { ...prev, walletBalance: newBalance } : prev);
    });

    // Server is the source of truth for wallet, role and stats.
    socket.on('profileUpdate', (profile) => {
      setUser(prev => (prev && profile && prev.id === profile.id) ? { ...prev, ...profile } : prev);
    });

    socket.on('nameTaken', ({ wanted, kept }) => {
      pushToast({ kind: 'error', title: 'Name taken', text: `"${wanted}" belongs to another player — you're still ${kept}. Change it in Profile.` });
    });

    socket.on('errorMsg', (msg) => {
      playSound('error', { shakeScreen: false });
      pushToast({ kind: 'error', title: 'Oops', text: String(msg) });
    });

    socket.on('winnerDeclared', ({ winnerName, claimType, prize }) => {
      // game screens play their own win/lose sounds; Tambola prize claims get a coin chime
      if (['jaldi5', 'fourCorners', 'rowTop', 'rowMid', 'rowBot', 'fullHouse'].includes(claimType)) playSound('coin');
      const labels = {
        jaldi5: 'Early 5', fourCorners: 'Four Corners', rowTop: 'Top Line', rowMid: 'Middle Line', rowBot: 'Bottom Line', fullHouse: 'Full House'
      };

      const prizeText = prize > 0 ? ` and received ${Math.round(prize).toLocaleString('en-IN')} coins` : '';
      const displayClaim = labels[claimType] || claimType; // Fallback to raw claimType
      const gamePrefix = labels[claimType] ? 'TAMBOLA' : 'WINNER';

      pushToast({ kind: 'win', title: `${gamePrefix}!`, text: `${winnerName} won ${displayClaim}${prizeText}` });
    });

    socket.on('joinedRoom', () => playSound('join'));
    socket.on('roomCreated', ({ code, type }) => {
      setRoomCode(code);
      setGameType(type);
    });
    socket.on('joinedRoom', ({ code, type }) => {
      setRoomCode(code);
      setGameType(type);
    });
    socket.on('gameRestarted', () => setMyTickets([]));

    return () => {
      socket.off('gameStateUpdate');
      socket.off('ticketUpdate');
      socket.off('walletUpdate');
      socket.off('dailyBonus');
      socket.off('profileUpdate');
      socket.off('errorMsg');
      socket.off('nameTaken');
      socket.off('winnerDeclared');
      socket.off('roomCreated');
      socket.off('joinedRoom');
      socket.off('gameRestarted');
    };
  }, []);

  return (
    <AppContext.Provider value={{ user, setUser, socket, gameState, setGameState, myTickets, setMyTickets, roomCode, setRoomCode, gameType, setGameType }}>
      {!introDone && <Intro onComplete={() => setIntroDone(true)} />}
      <RewardBurst />
      {/* In-game banners (replace browser alerts) */}
      <div className="fixed top-0 inset-x-0 z-[300] flex flex-col items-center gap-2 pt-[max(env(safe-area-inset-top),12px)] px-4 pointer-events-none">
        <AnimatePresence>
          {toasts.map(t => (
            <motion.div key={t.id} initial={{ y: -40, opacity: 0, scale: 0.95 }} animate={{ y: 0, opacity: 1, scale: 1 }} exit={{ y: -30, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 420, damping: 30 }}
              className={`pointer-events-auto w-full max-w-sm flex items-center gap-3 px-4 py-3 rounded-2xl border shadow-[0_14px_30px_-12px_rgba(0,0,0,0.8)] ${t.kind === 'error' ? 'bg-rose-950/90 border-rose-400/30' : 'bg-gradient-to-r from-amber-500/95 to-orange-500/95 border-amber-200/50 text-amber-950'}`}
              onClick={() => setToasts(list => list.filter(x => x.id !== t.id))}>
              <span className="shrink-0 w-9 h-9 rounded-xl grid place-items-center bg-black/15">{t.kind === 'error' ? <AlertTriangle size={20} className="text-rose-300" /> : t.kind === 'coins' ? <Coins size={20} /> : <Trophy size={20} />}</span>
              <span className="min-w-0">
                <span className="block font-black text-sm leading-tight">{t.title}</span>
                <span className={`block text-sm leading-snug ${t.kind === 'error' ? 'text-rose-100' : ''}`}>{t.text}</span>
              </span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
      <Router>
        <div className="app-container relative min-h-screen">
          {/* soft top glow (gradient, not a blur filter — blur filters are very slow on Android) */}
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full max-w-lg h-96 bg-[radial-gradient(ellipse_at_center,rgba(59,130,246,0.18),transparent_70%)] pointer-events-none -z-10"></div>
          <RouteCurtain />
          <CoinGate user={user} />
          <Suspense fallback={<RouteFallback />}>
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/room" element={<GameRoom />} />
              <Route path="/tictactoe" element={<TicTacToe />} />
              <Route path="/sos" element={<SOSGame />} />
              <Route path="/snakesladders" element={<SnakesLadders />} />
              <Route path="/ludo" element={<Ludo />} />
              <Route path="/blockblast" element={<BlockBlast />} />
              <Route path="/bubbleshooter" element={<BubbleShooter />} />
              <Route path="/sweetmatch" element={<SweetMatch />} />
              <Route path="/rummy" element={<Rummy />} />
              <Route path="/paddleduel" element={<PaddleDuel />} />
              <Route path="/stardefender" element={<StarDefender />} />
              <Route path="/tile2048" element={<Tile2048 />} />
              <Route path="/snake" element={<RetroSnake />} />
              <Route path="/bricksmash" element={<BrickSmash />} />
              <Route path="/blockdrop" element={<BlockDrop />} />
              <Route path="/dropball" element={<DropBall />} />
              <Route path="/laneracer" element={<LaneRacer />} />
              <Route path="/spaceraid" element={<SpaceRaid />} />
              <Route path="/glowmaze" element={<GlowMaze />} />
              <Route path="/pinball" element={<PinballBlitz />} />
              <Route path="/skyhopper" element={<SkyHopper />} />
              <Route path="/pixelrun" element={<PixelRun />} />
              <Route path="/minesweep" element={<MineSweep />} />
              <Route path="/sudoku" element={<Sudoku />} />
              <Route path="/memoryflip" element={<MemoryFlip />} />
              <Route path="/colorpour" element={<ColorPour />} />
              <Route path="/ringsplash" element={<RingSplash />} />
              <Route path="/territorywar" element={<TerritoryWar />} />
              <Route path="/agargame" element={<AgarGame />} />
              <Route path="/battleroyale" element={<BattleRoyale />} />
              <Route path="/bombergrid" element={<BomberGrid />} />
              <Route path="/coredefense" element={<CoreDefense />} />
              <Route path="/cararena" element={<CarArena />} />
              <Route path="/truthdare" element={<TruthDare />} />
              <Route path="/moodu" element={<Moodu />} />
              <Route path="/admin" element={<AdminPanel />} />
              <Route path="/leaderboard" element={<Leaderboard />} />
              <Route path="/ledger" element={<Ledger />} />
              <Route path="/profile" element={<Profile />} />
            </Routes>
          </Suspense>
        </div>
      </Router>
    </AppContext.Provider>
  );
}

export default App;
