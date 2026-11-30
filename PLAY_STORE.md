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

## Left for you (about 15 minutes)

### 1. Create the upload key (once, only you know the password)

Run this in PowerShell, then back up the folder `D:\New folder\sv-game-zone-keys` to Google Drive or a USB stick:

```powershell
& "D:\New folder\sv-game-zone-tools\make-upload-key.ps1"
```

### 2. Build the signed bundle

```powershell
bash "D:/New folder/sv-game-zone-tools/build-release.sh"
```

It should print `SIGNED - ready to upload`. The file is:

```
D:\New folder\sv-game-zone\frontend\android\app\build\outputs\bundle\release\app-release.aab
```

### 3. Play Console → SV Game Zone → Store settings → Store listing contact details

Enter the support email you want shown publicly on Google Play. Website is optional (you can use https://houseee-game-server.onrender.com/privacy).

### 4. Play Console → App content → Content ratings → Start questionnaire

1. Email: your contact email. Category: **Game**. Accept the IARC terms.
2. Answer truthfully. Suggested answers based on the app:
   - Violence: only mild, cartoon or fantasy (arcade shooters hit spaceships and objects; nothing realistic and no blood). If unsure, answer **Yes** to fantasy or cartoon violence only.
   - Fear, sexuality, language, controlled substances, crude humour: **No**.
   - **Simulated gambling: Yes.** Rummy uses chips with no real-money value, and there is a daily spin wheel. Real-money gambling: **No**.
   - Users can interact or communicate: **Yes** (online rooms with voice chat; display names are shown).
   - Shares user location: **No**. Digital purchases: **No**.
3. Save, then apply the rating.

### 5. Closed test (required for new personal developer accounts)

Play only allows production after a **closed test with at least 12 testers for 14 days in a row**.

1. Go to **Test and release → Testing → Closed testing** and create a track.
2. Upload `app-release.aab`. When asked, choose **Play App Signing** (recommended).
3. Add at least 12 testers' Gmail addresses (friends or classmates), save, and send for review.
4. Share the opt-in link. Each tester taps **Become a tester**, then installs from Play.
5. After 14 days, open the Dashboard → **Apply for production** and answer the questions about the test.

### Every later update

1. Bump `versionCode` (+1) and `versionName` in `frontend/android/app/build.gradle`.
2. Run `build-release.sh`.
3. Upload the new `.aab`.
