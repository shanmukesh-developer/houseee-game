// Runs the rummy bots' thinking on a background thread so the table never freezes
// (a bot's search can take 300–500 ms on a phone — on the main thread that's a visible stall).
import { botDrawChoice, botAfterDraw } from './engine';

self.onmessage = (e) => {
    const { id, kind, args } = e.data;
    let result = null, error = null;
    try {
        result = kind === 'draw' ? botDrawChoice(...args) : botAfterDraw(...args);
    } catch (err) {
        error = String(err && err.message || err);
    }
    self.postMessage({ id, result, error });
};
