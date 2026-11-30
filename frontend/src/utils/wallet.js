// One coin wallet for every game. The server decides every coin move
// (backend/utils/wallet.js); this file only asks it to.
//   - finished game: -10, win / finished level: +50   -> settleGame()
//   - Rummy tables, spin and missions                 -> rummyMove()
import { socket } from '../context/AppContext';

export const PLAY_FEE = 10;
export const WIN_PAY = 50;
export const DAILY_COINS = 1000;

// Rummy and Tambola move coins with their own table / prize rules.
const OWN_ECONOMY = new Set(['/rummy', '/room']);
export const paysPlayFee = (path) => !OWN_ECONOMY.has(path);

const ask = (event, payload) => new Promise((resolve) => {
    if (!socket.connected) { resolve({ ok: false, error: 'offline' }); return; }
    socket.timeout(8000).emit(event, payload, (err, res) => resolve(err ? { ok: false, error: 'timeout' } : res));
});

/** A game round ended. result: 'win' | 'best' | 'level' pay +50; anything else just costs the fee. */
export function settleGame(path, gameName, result) {
    if (!paysPlayFee(path)) return Promise.resolve({ ok: false, error: 'own economy' });
    return ask('walletSettle', { game: gameName, result });
}

/** Rummy money: kind is entry | loss | win | bonus | spin | mission. */
export function rummyMove(delta, kind) {
    return ask('walletRummy', { delta, kind });
}
