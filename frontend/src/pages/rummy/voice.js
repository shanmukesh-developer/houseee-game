// Voice chat that works across any network (Jio ↔ Airtel, different states, behind CGNAT):
// audio is relayed through our own Socket.IO server instead of a peer-to-peer link.
// Capture → downsample to 16 kHz → μ-law (8-bit) → ~100 ms frames → server → friends.
// A noise gate only sends while you are actually speaking, which saves mobile data and avoids echo loops.
import { useCallback, useEffect, useRef, useState } from 'react';

const RATE = 16000;
const FRAME = 1600;          // 100 ms at 16 kHz
const GATE = 0.012;          // RMS below this counts as silence
const HANGOVER_MS = 350;     // keep sending a little after speech stops so words aren't clipped
const JITTER = 0.14;         // playback buffer (seconds) to smooth network jitter
const MAX_LAG = 0.6;         // if playback falls this far behind, skip ahead
const SPEAKER_KEY = 'sv_voice_speaker';

// ── μ-law codec (G.711) ──
function muEncode(f) {
    let s = Math.max(-1, Math.min(1, f)) * 32635;
    const sign = s < 0 ? 0x80 : 0;
    if (sign) s = -s;
    s += 132;
    let exp = 7;
    for (let m = 0x4000; (s & m) === 0 && exp > 0; m >>= 1) exp--;
    const mant = (s >> (exp + 3)) & 0x0f;
    return ~(sign | (exp << 4) | mant) & 0xff;
}
const MU_TABLE = (() => {
    const t = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
        const u = ~i & 0xff;
        const sign = u & 0x80, exp = (u >> 4) & 7, mant = u & 0x0f;
        let s = ((mant << 3) + 132) << exp;
        s -= 132;
        t[i] = (sign ? -s : s) / 32635;
    }
    return t;
})();

export function useVoiceRelay(socket, roomCode, myId, onError, event = 'rummyVoice') {
    const [micOn, setMicOn] = useState(false);
    const [error, setError] = useState(null);
    const [talking, setTalking] = useState({}); // userId -> true while we hear them (incl. me)
    const [speakerOn, setSpeakerOn] = useState(() => { try { return localStorage.getItem(SPEAKER_KEY) !== 'off'; } catch { return true; } });
    const speakerRef = useRef(speakerOn);
    const cap = useRef(null);     // capture graph
    const starting = useRef(null); // pending start: { cancelled } while the mic permission prompt is open
    const play = useRef({ ctx: null, next: {}, live: new Set() });
    const heard = useRef({});
    const seq = useRef(0);

    const outCtx = () => {
        const p = play.current;
        if (!p.ctx) {
            try { p.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; }
        }
        if (p.ctx.state === 'suspended') p.ctx.resume().catch(() => {});
        return p.ctx;
    };

    // incoming voice from friends
    useEffect(() => {
        if (!socket) return undefined;
        const onVoice = ({ userId, data }) => {
            if (!data || userId === myId || !speakerRef.current) return;
            const ctx = outCtx();
            if (!ctx) return;
            const bytes = new Uint8Array(data);
            const buf = ctx.createBuffer(1, bytes.length, RATE);
            const ch = buf.getChannelData(0);
            for (let i = 0; i < bytes.length; i++) ch[i] = MU_TABLE[bytes[i]];
            const src = ctx.createBufferSource();
            src.buffer = buf;
            src.connect(ctx.destination);
            const now = ctx.currentTime;
            let at = play.current.next[userId] || 0;
            if (at < now + 0.02 || at > now + MAX_LAG) at = now + JITTER;
            src.start(at);
            const live = play.current.live;
            live.add(src);
            src.onended = () => live.delete(src);
            play.current.next[userId] = at + buf.duration;
            heard.current[userId] = performance.now();
        };
        socket.on(event, onVoice);
        // browsers only allow audio after a tap: unlock on the first touch anywhere
        const unlock = () => outCtx();
        window.addEventListener('pointerdown', unlock, { once: true });
        return () => { socket.off(event, onVoice); window.removeEventListener('pointerdown', unlock); };
    }, [socket, myId, event]);

    // talking indicators (cheap: 4 checks a second, state only changes when someone starts/stops)
    useEffect(() => {
        const iv = setInterval(() => {
            const now = performance.now();
            const next = {};
            for (const [id, t] of Object.entries(heard.current)) if (now - t < 900) next[id] = true;
            setTalking((prev) => {
                const a = Object.keys(prev).sort().join(), b = Object.keys(next).sort().join();
                return a === b ? prev : next;
            });
        }, 250);
        return () => clearInterval(iv);
    }, []);

    // Fully release the microphone: no more frames are sent and the phone's mic light goes off.
    const stopMic = useCallback(() => {
        if (starting.current) starting.current.cancelled = true;
        const c = cap.current;
        cap.current = null;
        if (!c) return;
        c.live.on = false;
        c.proc.onaudioprocess = null;
        try { c.proc.disconnect(); } catch { /* ignore */ }
        try { c.src.disconnect(); } catch { /* ignore */ }
        c.stream.getTracks().forEach((t) => { t.enabled = false; t.stop(); });
        c.ctx.close().catch(() => {});
    }, []);

    const startMic = useCallback(async () => {
        setError(null);
        outCtx(); // also unlock playback on this tap
        const req = { cancelled: false };
        starting.current = req;
        let stream;
        try {
            stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
        } catch {
            if (starting.current === req) starting.current = null;
            if (req.cancelled) return false;
            setError('Microphone permission is needed for voice chat');
            onError?.('Allow the microphone to talk to your friends');
            return false;
        }
        if (starting.current === req) starting.current = null;
        // switched off (or left the room) while the permission prompt was open: release at once
        if (req.cancelled) { stream.getTracks().forEach((t) => t.stop()); return false; }
        const live = { on: true };
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const src = ctx.createMediaStreamSource(stream);
        const proc = ctx.createScriptProcessor(2048, 1, 1);
        const ratio = ctx.sampleRate / RATE;
        let pending = new Float32Array(0);
        let lastLoud = 0;
        proc.onaudioprocess = (e) => {
            if (!live.on) return;
            const input = e.inputBuffer.getChannelData(0);
            // downsample by averaging
            const n = Math.floor(input.length / ratio);
            const down = new Float32Array(n);
            for (let i = 0; i < n; i++) {
                const a = Math.floor(i * ratio), b = Math.min(input.length, Math.floor((i + 1) * ratio));
                let sum = 0;
                for (let j = a; j < b; j++) sum += input[j];
                down[i] = sum / Math.max(1, b - a);
            }
            const merged = new Float32Array(pending.length + down.length);
            merged.set(pending); merged.set(down, pending.length);
            let off = 0;
            while (merged.length - off >= FRAME) {
                const frame = merged.subarray(off, off + FRAME);
                off += FRAME;
                let rms = 0;
                for (let i = 0; i < frame.length; i++) rms += frame[i] * frame[i];
                rms = Math.sqrt(rms / frame.length);
                const now = performance.now();
                if (rms > GATE) lastLoud = now;
                if (now - lastLoud > HANGOVER_MS) continue; // silence: send nothing
                if (!live.on) break;
                const bytes = new Uint8Array(frame.length);
                for (let i = 0; i < frame.length; i++) bytes[i] = muEncode(frame[i]);
                socket.emit(event, { roomCode, userId: myId, seq: seq.current++, data: bytes.buffer });
                heard.current[myId] = now;
            }
            pending = merged.slice(off);
        };
        // ScriptProcessor needs a sink to run; route it through a muted gain so we never hear ourselves
        const mute = ctx.createGain();
        mute.gain.value = 0;
        src.connect(proc); proc.connect(mute); mute.connect(ctx.destination);
        cap.current = { ctx, src, proc, stream, live };
        return true;
    }, [socket, roomCode, myId, onError, event]);

    const toggleMic = useCallback(async () => {
        // a tap while it is on, or while the permission prompt is still open, always means OFF
        if (cap.current || starting.current) { stopMic(); setMicOn(false); return; }
        setMicOn(true);
        const ok = await startMic();
        setMicOn(!!ok && !!cap.current);
    }, [startMic, stopMic]);

    // Speaker: stop hearing everyone (and cut off what is already queued to play).
    const toggleSpeaker = useCallback(() => {
        const next = !speakerRef.current;
        speakerRef.current = next;
        setSpeakerOn(next);
        try { localStorage.setItem(SPEAKER_KEY, next ? 'on' : 'off'); } catch { /* ignore */ }
        if (!next) {
            const p = play.current;
            p.live.forEach((s) => { try { s.stop(); } catch { /* already ended */ } });
            p.live.clear();
            p.next = {};
            heard.current = Object.fromEntries(Object.entries(heard.current).filter(([id]) => id === myId));
        } else outCtx();
    }, [myId]);

    useEffect(() => () => stopMic(), [stopMic]);

    return { micOn, toggleMic, speakerOn, toggleSpeaker, talking, error };
}
