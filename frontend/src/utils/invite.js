// Send the room code to a friend anywhere: the phone's share sheet when available, else WhatsApp.
export function shareRoomInvite(code, gameTitle, host) {
    const text = `${host ? `${host} invited you to` : 'Join me in'} ${gameTitle} on SV Game Zone! 🎮\n\nOpen the app → Join a room → enter code: ${code}`;
    if (navigator.share) { navigator.share({ title: `SV Game Zone · ${gameTitle}`, text }).catch(() => {}); return; }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
}

