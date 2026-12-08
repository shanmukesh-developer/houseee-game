import React, { useCallback, useContext, useEffect, useState } from 'react';
import { AppContext, backendUrl } from '../context/AppContext';
import { useNavigate } from 'react-router-dom';
import { ShieldAlert, Users, PlusCircle, MinusCircle, ArrowLeft, KeyRound, RefreshCw, Coins } from 'lucide-react';

const KEY_STORE = 'houseee_admin_key';
const readKey = () => { try { return sessionStorage.getItem(KEY_STORE) || ''; } catch { return ''; } };

export default function AdminPanel() {
    const { user, setUser } = useContext(AppContext);
    const navigate = useNavigate();
    const [adminKey, setAdminKey] = useState(readKey);
    const [keyInput, setKeyInput] = useState('');
    const [players, setPlayers] = useState([]);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [query, setQuery] = useState('');

    useEffect(() => { if (!user) navigate('/'); }, [user, navigate]);

    const call = useCallback(async (path, opts = {}, key = adminKey) => {
        const res = await fetch(`${backendUrl}${path}`, {
            ...opts,
            headers: { 'Content-Type': 'application/json', 'x-admin-key': key, ...(opts.headers || {}) }
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
        return body;
    }, [adminKey]);

    const loadPlayers = useCallback(async (key = adminKey) => {
        if (!key) return;
        setBusy(true);
        try {
            setPlayers(await call('/api/admin/players', {}, key));
            setError('');
        } catch (e) {
            setError(e.message);
            if (e.message.includes('Admin key')) { setAdminKey(''); try { sessionStorage.removeItem(KEY_STORE); } catch { /* ignore */ } }
        } finally {
            setBusy(false);
        }
    }, [adminKey, call]);

    useEffect(() => { loadPlayers(); }, [loadPlayers]);

    const unlock = async (e) => {
        e.preventDefault();
        const key = keyInput.trim();
        if (!key || !user) return;
        setBusy(true);
        try {
            const { user: me } = await call('/api/admin/login', { method: 'POST', body: JSON.stringify({ userId: user.id }) }, key);
            try { sessionStorage.setItem(KEY_STORE, key); } catch { /* ignore */ }
            setAdminKey(key);
            setKeyInput('');
            setUser(prev => ({ ...prev, role: me.role }));
            setError('');
        } catch (err) {
            setError(err.message === 'Admin key required' ? 'Wrong admin key' : err.message);
        } finally {
            setBusy(false);
        }
    };

    const changeWallet = async (userId, amount, action) => {
        try {
            const { user: updated } = await call('/api/admin/wallet', { method: 'POST', body: JSON.stringify({ userId, amount, action }) });
            setPlayers(ps => ps.map(p => (p.id === userId ? updated : p)));
        } catch (e) {
            setError(e.message);
        }
    };

    if (!user) return null;

    if (!adminKey) {
        return (
            <div className="min-h-screen flex items-center justify-center p-4">
                <form onSubmit={unlock} className="glass-panel p-8 w-full max-w-sm text-center space-y-5">
                    <KeyRound size={40} className="mx-auto text-action" />
                    <h1 className="text-2xl font-black text-white">Admin access</h1>
                    <p className="text-slate-400 text-sm">Enter the admin key set on the game server.</p>
                    <input
                        type="password"
                        value={keyInput}
                        onChange={e => setKeyInput(e.target.value)}
                        className="w-full bg-slate-900/70 border border-slate-700 rounded-xl px-4 py-3 text-white outline-none focus:border-action"
                        placeholder="Admin key"
                        autoComplete="off"
                    />
                    {error && <p className="text-red-400 text-sm">{error}</p>}
                    <button disabled={busy} className="btn-neon w-full disabled:opacity-50">{busy ? 'Checking…' : 'Unlock'}</button>
                    <button type="button" onClick={() => navigate('/')} className="text-slate-400 text-sm hover:text-white">Back to lobby</button>
                </form>
            </div>
        );
    }

    const shown = players.filter(p => p.name.toLowerCase().includes(query.toLowerCase()));

    return (
        <div className="min-h-screen py-8 px-4 md:px-8 max-w-4xl mx-auto">
            <div className="flex items-center gap-3 mb-6 border-b border-slate-800 pb-5">
                <button onClick={() => navigate('/')} className="p-2 rounded-xl bg-slate-800/70 hover:bg-slate-700" aria-label="Back">
                    <ArrowLeft size={20} />
                </button>
                <ShieldAlert size={30} className="text-action" />
                <div>
                    <h1 className="text-2xl font-black text-white">Admin Control Center</h1>
                    <p className="text-slate-500 text-sm">All players and wallets, saved in the database.</p>
                </div>
                <button onClick={() => loadPlayers()} className="ml-auto p-2 rounded-xl bg-slate-800/70 hover:bg-slate-700" aria-label="Refresh">
                    <RefreshCw size={20} className={busy ? 'animate-spin' : ''} />
                </button>
            </div>

            {error && <p className="mb-4 text-red-400 text-sm">{error}</p>}

            <div className="glass-panel p-5">
                <div className="flex items-center justify-between gap-3 mb-4">
                    <h2 className="text-lg font-bold text-slate-300 flex items-center gap-2"><Users size={18} /> Players ({players.length})</h2>
                    <input
                        value={query}
                        onChange={e => setQuery(e.target.value)}
                        placeholder="Search name"
                        className="bg-slate-900/70 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-action w-40"
                    />
                </div>
                <div className="divide-y divide-slate-800/70">
                    {shown.map(p => (
                        <div key={p.id} className="flex items-center gap-3 py-3">
                            <div className="flex-1 min-w-0">
                                <div className="font-semibold text-white truncate">
                                    {p.name} {p.id === user.id && <span className="text-xs text-action ml-1">(You)</span>}
                                    {p.role === 'admin' && <span className="text-[10px] ml-2 px-1.5 py-0.5 rounded bg-action/20 text-action uppercase">admin</span>}
                                </div>
                                <div className="text-xs text-slate-500 truncate">{p.id}</div>
                            </div>
                            <span className={`inline-flex items-center gap-1 font-mono text-lg ${p.walletBalance >= 2 ? 'text-neonGreen' : 'text-red-400'}`}><Coins size={15} />{Math.floor(Number(p.walletBalance || 0)).toLocaleString('en-IN')}</span>
                            <button onClick={() => changeWallet(p.id, 10, 'deduct')} className="p-2 bg-slate-800 hover:bg-slate-700 rounded-lg text-red-400" title="Deduct 10 coins"><MinusCircle size={18} /></button>
                            <button onClick={() => changeWallet(p.id, 10, 'add')} className="p-2 bg-slate-800 hover:bg-slate-700 rounded-lg text-green-400" title="Add 10 coins"><PlusCircle size={18} /></button>
                        </div>
                    ))}
                    {shown.length === 0 && <p className="text-center text-slate-500 py-8 italic">No players yet.</p>}
                </div>
            </div>
        </div>
    );
}
