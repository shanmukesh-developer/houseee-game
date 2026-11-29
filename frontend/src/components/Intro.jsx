import React, { useEffect, useRef, useState } from 'react';
import logo from '../assets/sv-logo.png';

// Brand intro: GPU-only animation (transform + opacity), matches the native splash colour,
// continues by itself in ~1.5s and any tap skips it.
const HOLD_MS = 1500;
const FADE_MS = 320;

export default function Intro({ onComplete }) {
    const [leaving, setLeaving] = useState(false);
    const done = useRef(false);

    const finish = () => {
        if (done.current) return;
        done.current = true;
        setLeaving(true);
        setTimeout(onComplete, FADE_MS);
    };

    useEffect(() => {
        const t = setTimeout(finish, HOLD_MS);
        return () => clearTimeout(t);
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    return (
        <div onPointerDown={finish}
            className="sv-intro fixed inset-0 z-[100] flex flex-col items-center justify-center overflow-hidden"
            style={{ opacity: leaving ? 0 : 1, transition: `opacity ${FADE_MS}ms ease-out` }}>
            <div className="sv-intro-rays" aria-hidden />
            <div className="sv-intro-logo relative">
                <img src={logo} alt="" width={132} height={132} className="block rounded-[30px] shadow-[0_18px_40px_-10px_rgba(80,60,255,0.65)]" draggable={false} />
                <span className="sv-intro-shine" aria-hidden />
            </div>
            <div className="sv-intro-word mt-7 font-display font-black text-white text-[30px] tracking-[0.18em] leading-none">
                SV GAME ZONE
            </div>
            <div className="sv-intro-tag mt-3 text-[11px] font-bold tracking-[0.42em] uppercase text-sky-200/70">
                Play · Compete · Rule
            </div>
            <div className="absolute bottom-[max(env(safe-area-inset-bottom),28px)] w-28 h-[3px] rounded-full bg-white/10 overflow-hidden">
                <div className="sv-intro-bar h-full w-full rounded-full bg-gradient-to-r from-violet-400 via-sky-400 to-cyan-300" />
            </div>
        </div>
    );
}
