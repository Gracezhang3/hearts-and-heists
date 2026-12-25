# Hearts & Heists 💌

A two-player game for couples, styled like an open-world crime game, with a game-style map of your real city.

- **Missions:** send each other little missions with a pin, difficulty stars, tokens and a bonus reward.
  When they arrive, a "Location reached" screen pops up. They submit photo evidence, and you approve it.
- **Memory Lane:** hide your old date spots on their map as **?** blips. Each one opens into your photos and a note.
  They can open it from home (or answer a question you set), and it pops open on its own if they walk past.
- **Love tokens + Gift Shop:** finishing missions and finding memories earns tokens. You stock their shop with
  I.O.U. cards, food treats, date nights, gift cards and **locked** gifts with secret messages and photos.
  They spend tokens to unlock them, then tap **Use it now** when they want to redeem one.
- **Wishlists:** each of you keeps one. Tap your partner's wish to turn it into a gift.
- **Players:** choose an emoji or photo avatar, a color and a title. Leave a full-screen **welcome message**
  they see the next time they open the app (perfect for an anniversary).
- **Real app feel:** add it to the home screen for an app icon, full-screen mode and push notifications.

## Try it now (demo mode)

With the placeholder values in `config.js`, the app runs in **demo mode**, with data saved only in this browser.
"Player 2" has already hidden three memories, stocked your shop and left you a message.

To run it locally: `python3 -m http.server 8080`, then open http://localhost:8080

## Go live (about 15 minutes, all free)

### 1. Supabase: accounts, sync, photos
1. Create a free project at https://supabase.com.
2. **SQL Editor → New query**: paste all of [`supabase/schema.sql`](supabase/schema.sql) and click **Run**.
3. **Project Settings → API**: copy the **Project URL** and the **anon public** key into `config.js`.
   (The anon key is safe to publish. The database rules mean only the two of you see your data, and
   locked photos and messages stay hidden until they're unlocked.)
4. **Authentication → URL Configuration**: set **Site URL** to your GitHub Pages address.
   Optional: **Authentication → Providers → Email** → switch off "Confirm email".

### 2. GitHub Pages: hosting
1. Create a GitHub repository and push this folder. (`secrets/` is git-ignored. Keep it that way.)
2. **Settings → Pages**: Source = *Deploy from a branch*, Branch = `main`, folder `/ (root)`.
3. It goes live at `https://<username>.github.io/<repo>/` within a minute or two.

### 3. Push notifications
1. **Edge Functions → Secrets**: add the three values from `secrets/vapid-keys.txt`
   (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`; put your own email in the subject).
2. **Edge Functions → Deploy a new function → Via editor**: name it `notify`, paste
   [`supabase/functions/notify/index.ts`](supabase/functions/notify/index.ts), and deploy.
3. **Database → Webhooks → Create a new hook**, three times, one each for the `missions`, `memories` and `rewards` tables:
   events **Insert** + **Update**, type **Supabase Edge Functions**, function **notify**.

### 4. Install it on your phones
- **iPhone (iOS 16.4+):** open the link in **Safari** → Share → **Add to Home Screen**. Open it from the
  home-screen icon, then go to **Me → Turn on notifications**.
- **Android:** open in Chrome → **Install app** (or the Me tab's 📲 button) → Me → Turn on notifications.

Then both of you sign up, pair with the 6-letter code in the **Me** tab, and start creating.

## Notes
- Location only works while the app is open. Browsers can't track you in the background.
- Map: OpenStreetMap data via OpenFreeMap, drawn in a custom style (colors are at the top of [`mapstyle.js`](mapstyle.js)).
  Waypoint routes use the public OSRM router: tapping **GPS**/**Set waypoint** sends your position to it.
- A true App Store app would need Apple's $99/year developer program. The home-screen app needs nothing.
