import React, { useCallback, useContext, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppContext } from '../context/AppContext';
import { CardDefs } from './rummy/Cards';
import Lobby from './rummy/Lobby';
import MeldTable from './rummy/MeldTable';
import IndianTable from './rummy/IndianTable';
import OnlineTable from './rummy/OnlineTable';
import { readChips, writeChips, loadProfile, saveProfile, addXp, trackMission } from './rummy/profile';

// ── Rummy hub: offline vs computer players, practice chips only (no real money) ──
// Modes: "Meld Rummy" (lay-down, default) and "13-Card Rummy" (Indian points rummy).
const PREFS_KEY = 'sv_rummy_prefs';
const readPrefs = () => {
    try { return { mode: 'meld', players: 3, ...(JSON.parse(localStorage.getItem(PREFS_KEY)) || {}) }; } catch { return { mode: 'meld', players: 3 }; }
};
const avatarOf = (user) => {
    const a = user?.avatar;
    if (a && (/^a\d+$/.test(a) || [...a].length <= 2)) return a;
    if (user?.name) return user.name.trim().charAt(0).toUpperCase() || '🙂';
    return '🙂';
};

export default function Rummy() {
    const navigate = useNavigate();
    const ctx = useContext(AppContext) || {};
    const user = ctx.user || null;
    const [chips, setChipsState] = useState(readChips);
    const setChips = useCallback((v) => {
        setChipsState((prev) => {
            const next = Math.max(0, Math.round(typeof v === 'function' ? v(prev) : v));
            writeChips(next);
            return next;
        });
    }, []);
    const [profile, setProfile] = useState(loadProfile);
    const [prefs, setPrefs] = useState(readPrefs);
    const [table, setTable] = useState(null);
    // play with friends straight from the Rummy screen: the server answers 'roomCreated' /
    // 'joinedRoom' and App switches this page to the online table
    const [friendsBusy, setFriendsBusy] = useState(false);
    useEffect(() => {
        const s = ctx.socket;
        if (!s) return undefined;
        const off = () => setFriendsBusy(false);
        s.on('errorMsg', off);
        return () => s.off('errorMsg', off);
    }, [ctx.socket]);
    const needPlayer = () => { navigate('/'); };
    const createRoom = () => {
        if (!user) { needPlayer(); return; }
        setFriendsBusy(true);
        ctx.socket.emit('createRoom', { userId: user.id, userFallback: user, gameType: 'rummy' });
        setTimeout(() => setFriendsBusy(false), 12000);
    };
    const joinRoom = (code) => {
        if (!user) { needPlayer(); return; }
        setFriendsBusy(true);
        ctx.socket.emit('joinRoom', { userId: user.id, roomCode: code, userFallback: user });
        setTimeout(() => setFriendsBusy(false), 12000);
    };
    const updatePrefs = (patch) => setPrefs((p) => {
        const next = { ...p, ...patch };
        try { localStorage.setItem(PREFS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
        return next;
    });
    const me = { name: user?.name ? String(user.name).split(' ')[0].slice(0, 12) : 'You', avatar: avatarOf(user), level: profile.level };

    // called by a table at the end of each round → XP, trophies, missions
    const onRoundEnd = useCallback(({ won, xp, trophies }) => {
        const cur = loadProfile();
        const { profile: next, levelsGained } = addXp({ ...cur, games: cur.games + 1, wins: cur.wins + (won ? 1 : 0), trophies: cur.trophies + (trophies || 0) }, xp);
        saveProfile(next);
        setProfile(next);
        trackMission('play');
        if (won) trackMission('win');
        return { levelsGained };
    }, []);

    // play with friends: a rummy room from Home → server-run online table
    if (ctx.roomCode && ctx.gameType === 'rummy' && user) {
        const out = () => { ctx.setRoomCode?.(null); ctx.setGameType?.(null); };
        return (
            <>
                <CardDefs />
                <OnlineTable socket={ctx.socket} user={user} roomCode={ctx.roomCode}
                    onLeaveHome={() => { out(); navigate('/'); }} onLeaveLobby={out} />
            </>
        );
    }

    if (table) {
        const Table = table.mode === 'meld' ? MeldTable : IndianTable;
        return (
            <>
                <CardDefs />
                <Table key={table.key} config={table} chips={chips} setChips={setChips} me={me} onRoundEnd={onRoundEnd} trackMission={trackMission}
                    onLeave={() => setTable(null)} onExit={() => navigate('/')} />
            </>
        );
    }
    return (
        <>
            <CardDefs />
            <Lobby me={me} chips={chips} setChips={setChips} profile={profile}
                mode={prefs.mode} setMode={(m) => updatePrefs({ mode: m })}
                players={prefs.players} setPlayers={(k) => updatePrefs({ players: k })}
                onPlay={(tier) => setTable({ mode: prefs.mode, players: prefs.players, tier, key: Date.now() })}
                onBack={() => navigate('/')}
                onCreateRoom={createRoom} onJoinRoom={joinRoom} friendsBusy={friendsBusy} />
        </>
    );
}
