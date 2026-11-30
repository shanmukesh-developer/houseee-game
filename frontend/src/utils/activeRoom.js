// The multiplayer room you're seated in, remembered across app restarts so Home can offer
// "Rejoin" after the phone closes the app in the background.
export const ACTIVE_ROOM_KEY = 'sv_active_room';
const MAX_AGE = 2 * 60 * 60 * 1000;

export function readActiveRoom() {
    try {
        const r = JSON.parse(localStorage.getItem(ACTIVE_ROOM_KEY) || 'null');
        return r && r.code && r.type && Date.now() - r.at < MAX_AGE ? r : null;
    } catch { return null; }
}
export function forgetActiveRoom() {
    try { localStorage.removeItem(ACTIVE_ROOM_KEY); } catch { /* ignore */ }
}
