# SV Game Zone: Google Play release

Last updated 30 Nov 2026.

## Already done

**App**
- Upgraded to Capacitor 8, targeting **Android 16 (API 36)**. Since 31 Aug 2026, Google requires this for new apps. Tested on an Android 16 emulator.
- Release signing is set up. The key itself is created by you (step 1 below).
- New **Profile → Privacy & data** section:
  - Privacy policy link
  - **Delete account**, which permanently removes the player from the server
- Fixed: Block Blast showed a blank screen for brand-new players.

**Server (live on Render)**
- Privacy policy: https://houseee-game-server.onrender.com/privacy
- Account deletion page: https://houseee-game-server.onrender.com/delete-account
- Test accounts are removed and kept off the leaderboards.

**Play Console: app "SV Game Zone"** (`com.shanmukesh.gamezone`, Game, Free; ZenWe untouched)

| Section | What was entered |
|---|---|
| Privacy policy | Set |
| Sign-in details | Nothing restricted |
| Ads | No ads |
| Advertising ID | Not used |
| Target audience | 18 and over |
| Government | No |
| Financial features | None |
| Health | None |
| Data safety | Name, user ID, college (optional), game activity, voice (ephemeral); nothing shared; encrypted in transit; deletion URL |
| Store listing | Name, short and full description |
| Graphics | Icon 512, feature graphic, 8 phone screenshots (sources in `sv-game-zone-tools/play-store/`) |
| Category | Game → Casual |

## Status (30 Nov 2026, 16:40): submitted for review

Everything in the Console is done, and **15 changes were sent to Google for review** (usually within 7 days):

- Upload key created by you; signed bundle **version 1 (1.0.0)**, target API 36, uploaded to **Closed testing - Alpha**
- Testers: the existing **ZENV closed testers** list (21 people). Country: India. Feedback: rohanmalladi866@gmail.com
- Contact email set; content rating questionnaire submitted
  - South Korea's board refused classification (common for card/chip games), so the app won't be offered in Korea. Everywhere else is unaffected.

## What happens next

1. Google reviews the closed test. When it's approved, the track page (**Test and release > Closed testing > Alpha > Testers**) shows the **opt-in link**.
2. Send that link to the 21 testers. Each one taps **Become a tester**, then installs from Play. You need **at least 12 opted in**.
3. Keep them opted in for **14 days in a row**, and ask them to actually play and send feedback.
4. After 14 days: Dashboard > **Apply for production** (answer the questions about the test).

## Every later update

1. Bump `versionCode` (+1) and `versionName` in `frontend/android/app/build.gradle`.
2. Run `bash "D:/New folder/sv-game-zone-tools/build-release.sh"`.
3. Create a new release on the same track and upload `app-release.aab`.

Keep the folder `D:/New folder/sv-game-zone-keys` backed up: it holds the upload key.
