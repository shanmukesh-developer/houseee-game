// Ask the background worker what a bot should do. Falls back to thinking inline if
// workers aren't available (very old WebViews) — slower, but never broken.
import { botDrawChoice, botAfterDraw } from './engine';

let worker = null;
let seq = 0;
const waiting = new Map();

function getWorker() {
    if (worker !== null) return worker;
    try {
        worker = new Worker(new URL('./botWorker.js', import.meta.url), { type: 'module' });
        worker.onmessage = (e) => {
            const w = waiting.get(e.data.id);
            if (!w) return;
            waiting.delete(e.data.id);
            if (e.data.error) w.fallback(); else w.resolve(e.data.result);
        };
        worker.onerror = () => {
            // worker failed to load: answer everything still waiting inline, and stop using it
            for (const w of waiting.values()) w.fallback();
            waiting.clear();
            worker = false;
        };
    } catch {
        worker = false;
    }
    return worker;
}

function think(kind, args) {
    const inline = () => (kind === 'draw' ? botDrawChoice(...args) : botAfterDraw(...args));
    const w = getWorker();
    if (!w) return Promise.resolve(inline());
    return new Promise((resolve) => {
        const id = ++seq;
        waiting.set(id, { resolve, fallback: () => resolve(inline()) });
        w.postMessage({ id, kind, args });
    });
}

export const thinkDraw = (hand, wr, top, turns, skill) => think('draw', [hand, wr, top, turns, skill]);

// cards come back as copies from the worker → map them back onto the real hand objects
export async function thinkAfterDraw(hand, wr, drawnOpenId, skill) {
    const act = await think('after', [hand, wr, drawnOpenId, skill]);
    if (act && act.declare) {
        const byId = Object.fromEntries(hand.map((c) => [c.id, c]));
        act.declare.groups = act.declare.groups.map((g) => g.map((c) => byId[c.id] || c));
    }
    return act;
}
