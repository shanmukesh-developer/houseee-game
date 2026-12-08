import React from 'react';
import { io } from 'socket.io-client';

const getBackendUrls = () => {
    const multi = import.meta.env.VITE_BACKEND_URLS;
    if (multi && multi.trim() !== '') {
        return multi.split(',').map(u => u.trim().replace(/\/+$/, '')).filter(Boolean);
    }

    const envUrl = import.meta.env.VITE_BACKEND_URL;
    if (envUrl && envUrl.trim() !== '') return [envUrl.trim().replace(/\/+$/, '')];

    const hostname = window.location.hostname;

    if (hostname.includes('render.com') || hostname.includes('pages.dev') || hostname.includes('vercel.app')) {
        return ['https://houseee-game-2.onrender.com'];
    }

    if (hostname !== 'localhost' && hostname !== '127.0.0.1') {
        return [`http://${hostname}:5000`];
    }

    return ['http://localhost:5000'];
};

export const backendMirrors = getBackendUrls();
export const backendUrl = backendMirrors[0];

export const socket = io(backendUrl, {
    transports: ['websocket', 'polling'],
    upgrade: true,
    rememberUpgrade: true,
    reconnection: true,
    reconnectionDelay: 600,
    reconnectionDelayMax: 4000,
    timeout: 60000 // free server can take ~50s to wake up
});

// If multiple free backend mirrors are configured via VITE_BACKEND_URLS, race /healthz
// and fail over automatically if the primary server is sleeping or overloaded.
if (backendMirrors.length > 1) {
    Promise.any(
        backendMirrors.map(async (url) => {
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 3500);
            try {
                const res = await fetch(`${url}/healthz`, { signal: ctrl.signal });
                if (!res.ok) throw new Error('unhealthy');
                return url;
            } finally {
                clearTimeout(timer);
            }
        })
    ).then((fastestUrl) => {
        if (fastestUrl && fastestUrl !== socket.io.uri && !socket.connected) {
            socket.io.uri = fastestUrl;
            socket.connect();
        }
    }).catch(() => { /* fallback stays on primary */ });
}

// dev builds only: lets tests simulate a dropped connection (never present in release builds)
if (import.meta.env.DEV) window.__svSocket = socket;
export const AppContext = React.createContext();
