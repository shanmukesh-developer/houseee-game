import React, { useContext, useRef } from 'react';
import { Mic, MicOff, Volume2, VolumeX } from 'lucide-react';
import { AppContext } from '../context/AppContext';
import { useVoiceRelay } from '../pages/rummy/voice';

// Group voice chat for every multiplayer room. Audio is relayed through our server, so it
// works between any networks (different states, Jio ↔ Airtel, CGNAT) and with any number of
// players — not just one opponent. Only sends while you speak (saves data).
export default function VoiceChat() {
    const { user, socket, roomCode, gameState } = useContext(AppContext);
    const toastRef = useRef(null);
    const voice = useVoiceRelay(socket, roomCode, user?.id, (m) => { toastRef.current = m; }, 'roomVoice');
    const players = gameState?.players || [];
    const others = players.filter((p) => p.id !== user?.id);
    if (!roomCode || !user || !others.length) return null;

    const talkers = others.filter((p) => voice.talking[p.id]);
    const label = voice.error ? 'Allow mic' : talkers.length ? `${talkers[0].name}${talkers.length > 1 ? ` +${talkers.length - 1}` : ''} talking`
        : voice.micOn ? (voice.talking[user.id] ? 'Talking…' : 'Mic on') : 'Voice';

    return (
        <div className="flex items-center gap-1.5">
        <button onClick={voice.toggleMic} data-fx="off" aria-label={voice.micOn ? 'Mute microphone' : 'Turn on voice chat'}
            className={`relative h-10 pl-2.5 pr-3 rounded-xl border flex items-center gap-1.5 text-[12px] font-black whitespace-nowrap transition-colors ${voice.micOn ? 'bg-emerald-500/90 border-emerald-200 text-emerald-950' : talkers.length ? 'bg-sky-500/25 border-sky-300/60 text-sky-100' : 'bg-white/10 border-white/15 text-white/85'}`}>
            {voice.micOn ? <Mic size={16} /> : <MicOff size={16} />}
            <span className="max-w-[110px] truncate">{label}</span>
            {(voice.talking[user.id] || talkers.length > 0) && (
                <span className={`absolute -inset-0.5 rounded-xl border-2 animate-ping pointer-events-none ${voice.micOn ? 'border-emerald-300' : 'border-sky-300'}`} />
            )}
        </button>
        <button onClick={voice.toggleSpeaker} data-fx="off" aria-label={voice.speakerOn ? "Stop hearing friends' voices" : "Hear friends' voices"}
            className={`h-10 w-10 rounded-xl border grid place-items-center transition-colors ${voice.speakerOn ? 'bg-white/10 border-white/15 text-white/85' : 'bg-rose-500/25 border-rose-300/60 text-rose-100'}`}>
            {voice.speakerOn ? <Volume2 size={16} /> : <VolumeX size={16} />}
        </button>
        </div>
    );
}
