# Testing

- **Lint:** `cd frontend && npx eslint src/pages/<Game>.jsx` (no new errors).
- **Build:** `npx vite build`; Android: `build-apk.sh` then `adb install -r`.
- **Preview:** dev server via `.claude/launch.json` (`houseee-local`, frontend 5174 + backend 5000), phone viewport 375×812.
- **Device:** owner's phone over adb (`phone.sh` screenshots). Only report a test as passed when it was actually run.

| Date | What | Result |
|---|---|---|
| 29 Nov | Sweet Match v2, rewards, intro | preview + phone OK |
| 29 Nov | Unique names (server rules) | scripted socket/API test OK |
| 29 Nov | Board, retro, childhood, arena premium pass | helpers played each in preview; phone pass pending |
| 29 Nov | Snakes & Ladders vs computer | preview roll + move OK |
