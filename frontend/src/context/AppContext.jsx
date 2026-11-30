import React from 'react';
import { io } from 'socket.io-client';

const getBackendUrl = () => {
    const envUrl = import.meta.env.VITE_BACKEND_URL;
    if (envUrl && envUrl.trim() !== '') return envUrl;

    const hostname = window.location.hostname;

    if (hostname.includes('render.com')) {
        console.error("VITE_BACKEND_URL is missing in Render environment variables!");
        return 'https://houseee-game-2.onrender.com';
    }

    if (hostname !== 'localhost' && hostname !== '127.0.0.1') {
        return `http://${hostname}:5000`;
    }

    return 'http://localhost:5000';
};

export const backendUrl = getBackendUrl().replace(/\/+$/, '');
export const socket = io(backendUrl, {
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
    timeout: 60000 // free server can take ~50s to wake up
});
// dev builds only: lets tests simulate a dropped connection (never present in release builds)
if (import.meta.env.DEV) window.__svSocket = socket;
export const AppContext = React.createContext();
