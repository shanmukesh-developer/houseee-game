# SV Game Zone — architecture

## Stack
- **Frontend:** React 19 + Vite 7 + Tailwind 3 + framer-motion (`frontend/`). Each game is one page in `frontend/src/pages/<Game>.jsx` (Rummy also has `pages/rummy/`).
- **Android:** Capacitor 7 wraps the built web app (`frontend/android`, appId `com.shanmukesh.gamezone`). Build: `D:\New folder\sv-game-zone-tools\build-apk.sh`.
- **Backend:** Node + Express + Socket.IO (`backend/index.js`), in-memory rooms, Supabase Postgres for players/transactions (`backend/db.js`). Hosted on Render.

## How a game plugs in
1. Page component in `frontend/src/pages/` (default export).
2. Route in `frontend/src/App.jsx`.
3. Catalogue entry in `frontend/src/games.js` (key, route, title, subtitle, category, colours, howTo; `solo: true` for single-player).
4. Shelf on Home (`pages/Home.jsx` SHELVES) + cover art case in `components/GameArt.jsx`.

## Shared building blocks
| Module | Purpose |
|---|---|
| `utils/audio.js` | Synthesized sounds + haptics + trauma-based screen shake (`playSound`, `vibrate`, `shake`) |
| `utils/rewards.js` | SV Pulse: XP, tiers, hot streak, daily spark, lucky drop; `reportGame(result)` once per game |
| `utils/difficulty.js` | `adaptiveSkill(route)` 0..1 for gentle bot/difficulty scaling |
| `components/RewardBurst.jsx` | XP card + level-up celebration |
| `components/Avatar.jsx` | 16 original portrait avatars |
| `components/GameArt.jsx` | SVG covers for every game |
| `components/Dice3D.jsx` | CSS 3D dice |

## Rendering patterns
- Real-time games: one rAF loop, dt-based, state in refs, offscreen-canvas sprite caches, DPR ≤ 2.
- Board/DOM games: transform/opacity animations only, memoized pieces.
- Every game: first-time how-to card (`sv_seen_<game>`), pause/auto-pause, shared end card (score, best, Home, Play again).
