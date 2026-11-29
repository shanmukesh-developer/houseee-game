// Android/iOS glue. Does nothing in a normal browser.
import { Capacitor } from '@capacitor/core';

export async function setupNative() {
    if (!Capacitor.isNativePlatform()) return;
    // Android WebView repaints backdrop blur every frame (big lag): the app turns it off.
    document.documentElement.classList.add('native');
    const [{ App }, { StatusBar, Style }] = await Promise.all([
        import('@capacitor/app'),
        import('@capacitor/status-bar'),
    ]);
    try {
        await StatusBar.setStyle({ style: Style.Dark });
        await StatusBar.setBackgroundColor({ color: '#070b18' });
    } catch { /* not supported on this device */ }

    // Hardware back: go back inside the app, leave only from the lobby.
    App.addListener('backButton', ({ canGoBack }) => {
        if (window.location.pathname !== '/' && canGoBack) window.history.back();
        else App.exitApp();
    });
}
