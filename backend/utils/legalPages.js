// Public pages Google Play needs: the privacy policy and the account-deletion page.
// Plain server-rendered HTML (no build step) so they stay up even if the app changes.
const UPDATED = '30 November 2026';
const APP = 'SV Game Zone';

const shell = (title, body) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · ${APP}</title>
<style>
  :root { color-scheme: dark; --bg:#0b0d1f; --card:#151935; --text:#e8eaf6; --muted:#a3a8cc; --accent:#a78bfa; --bad:#fb7185; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--text); font:16px/1.6 system-ui,-apple-system,Segoe UI,Roboto,sans-serif; }
  main { max-width: 760px; margin: 0 auto; padding: 32px 18px 64px; }
  h1 { font-size: 28px; margin: 0 0 4px; } h2 { font-size: 19px; margin: 28px 0 6px; color: #fff; }
  .muted { color: var(--muted); font-size: 14px; } a { color: var(--accent); }
  ul { padding-left: 20px; } li { margin: 4px 0; }
  .card { background: var(--card); border: 1px solid #262b55; border-radius: 16px; padding: 18px; margin-top: 18px; }
  label { display:block; font-weight:600; margin-bottom:6px; }
  input { width:100%; padding:12px; border-radius:10px; border:1px solid #333a70; background:#0e1129; color:var(--text); font:inherit; }
  button { margin-top:12px; padding:12px 18px; border:0; border-radius:10px; font:inherit; font-weight:700; background:var(--bad); color:#1a0710; cursor:pointer; }
  #msg { margin-top:12px; font-weight:600; }
</style></head><body><main>${body}</main></body></html>`;

const privacyPolicy = () => shell('Privacy Policy', `
<h1>Privacy Policy</h1>
<p class="muted">${APP} · last updated ${UPDATED}</p>
<p>${APP} is a collection of casual games you can play alone, against the computer, or with friends online.
This policy explains what information the app uses and why. We keep it to the minimum needed to run the games.</p>

<h2>No sign-up, no personal contact details</h2>
<p>You do not create an account with an email address, phone number or password. When you first open the app it
makes a random player ID on your device, and you choose a display name and a picture from the app's built-in set.</p>

<h2>What we store on our server</h2>
<ul>
  <li><b>Player ID</b> (random, made by the app) and the <b>display name</b> and <b>built-in avatar</b> you pick.</li>
  <li><b>Game progress:</b> games played, games won and your in-game coin balance, plus a history of in-game coin changes.</li>
  <li><b>College name</b>, only if you choose to add one for the college leaderboard.</li>
</ul>
<p>Your display name, avatar, wins and (if set) college appear on the public in-app leaderboards.</p>

<h2>Voice chat</h2>
<p>In online rooms you can turn on the microphone to talk with the other players in that room. The app asks for
microphone permission only when you tap the mic button. Your voice is sent through our server live to the other
players in the room and is <b>never recorded or stored</b>. You can turn the mic off at any time.</p>

<h2>Stored only on your device</h2>
<p>Settings (sound, vibration), best scores, levels and similar game data are kept on your phone and are not sent to us.</p>

<h2>What we do not do</h2>
<ul>
  <li>No ads and no advertising ID.</li>
  <li>No location, contacts, photos or files are accessed.</li>
  <li>We do not sell or share your information with anyone.</li>
  <li>In-game coins and chips have no real-money value; the app has no purchases, betting or cash prizes.</li>
</ul>

<h2>Where data is kept and how it is protected</h2>
<p>Game data is stored with our hosting and database providers (Render and Supabase). All traffic between the app and
our server is encrypted (HTTPS / secure WebSockets).</p>

<h2>Deleting your data</h2>
<p>Open <b>Profile → Delete account</b> in the app, or use the <a href="/delete-account">account deletion page</a>.
This permanently removes your player ID, name, avatar, college, game stats, coin balance and coin history from our
server. Data kept only on your device is removed when you uninstall the app.</p>

<h2>Children</h2>
<p>The app is not directed at children under 13 and we do not knowingly collect information from them.</p>

<h2>Changes and contact</h2>
<p>If this policy changes, the new version will be posted on this page with a new date. For any question about privacy,
contact us at the developer email address shown on the app's Google Play page.</p>
`);

const deletePage = () => shell('Delete your account', `
<h1>Delete your ${APP} account</h1>
<p class="muted">Developer: ${APP}</p>
<p>Deleting your account permanently removes from our server: your player ID, display name, avatar, college,
games played / won, coin balance and coin history. Your name also disappears from the leaderboards.
This cannot be undone. Nothing is kept afterwards.</p>

<h2>In the app (quickest)</h2>
<ol><li>Open ${APP} and tap your picture to open <b>Profile</b>.</li>
<li>Scroll down and tap <b>Delete account</b>, then confirm.</li></ol>

<h2>On this page</h2>
<p>If you no longer have the app, enter your <b>Player ID</b>. You can find it in the app under
<b>Profile → Delete account</b> (it starts with <code>user_</code>).</p>
<div class="card">
  <form id="f">
    <label for="pid">Player ID</label>
    <input id="pid" name="pid" placeholder="user_..." autocomplete="off" required pattern="[A-Za-z0-9_-]{3,64}">
    <button type="submit">Delete my account permanently</button>
    <div id="msg" role="status"></div>
  </form>
</div>
<script>
document.getElementById('f').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = document.getElementById('pid').value.trim(), msg = document.getElementById('msg');
  if (!confirm('Delete this account and all its game data permanently?')) return;
  msg.textContent = 'Deleting...';
  try {
    const r = await fetch('/api/account/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId: id }) });
    const d = await r.json().catch(() => ({}));
    msg.textContent = r.ok ? 'Done - the account and its data have been deleted.' : (d.error || 'Could not delete. Check the Player ID.');
  } catch { msg.textContent = 'Network error - please try again.'; }
});
</script>
<p class="muted" style="margin-top:24px"><a href="/privacy">Privacy Policy</a></p>
`);

module.exports = { privacyPolicy, deletePage };
