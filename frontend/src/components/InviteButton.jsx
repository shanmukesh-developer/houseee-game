import React from 'react';
import { Share2 } from 'lucide-react';
import { shareRoomInvite } from '../utils/invite';

export default function InviteButton({ code, gameTitle, host, compact = false }) {
    if (!code) return null;
    return (
        <button onClick={() => shareRoomInvite(code, gameTitle, host)} aria-label="Invite a friend"
            className={`h-10 ${compact ? 'px-2.5' : 'px-3'} rounded-xl bg-gradient-to-b from-[#3ee07a] to-[#16a34a] text-white text-[12px] font-black flex items-center gap-1.5 shadow-[0_3px_0_#0f5f2c] active:translate-y-[2px] whitespace-nowrap`}>
            <Share2 size={15} /> {compact ? 'Invite' : 'Invite friend'}
        </button>
    );
}
