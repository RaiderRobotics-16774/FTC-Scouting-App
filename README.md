# Raider Radar

**[Open the app](https://raiderrobotics-16774.github.io/FTC-Scouting-App/)** · [Master list](https://raiderrobotics-16774.github.io/FTC-Scouting-App/master.html)

Raider Radar is a printable, offline match scouting app for FTC events (2026-2027 game BIOBUZZ), built by Raider Robotics 16774.

One sheet = one robot in one match. Scouts fill in the match, team, and alliance, tick off what the robot did, mark its start position on the field diagram, rate it, and write notes. Each scout's phone keeps its saved entries. At the end, the lead scout collects everyone's entries into a **master list** by scanning QR codes, with no internet needed.

## At an event

**Before the event (online, once per phone):** open the team's GitHub Pages link on every phone and install it as an app, with the robot icon on the home screen:

- **Android / Chrome / Edge:** tap **Install app** in the top bar (or the browser menu's *Install app*).
- **iPhone / iPad:** in Safari tap **Share → Add to Home Screen**. The Install app button shows these steps.

Open the app once after installing, and visit the master list too, so everything is stored for offline use. Long-pressing the icon on Android offers a **Master list** shortcut.

**Scouts, every match:**
1. Fill in the sheet. A draft is kept automatically, so a refresh won't lose it.
2. Tap **Save entry** when the match ends. Match # and team # are required.
3. Tap **New entry** for the next match. Your scout name stays filled in.

**Collecting into the master list:**
1. Each scout taps **Saved**, then **Send all by QR**. Big transfers show several codes that cycle automatically.
2. The lead scout opens **Master list**, taps **Scan QR codes**, and points the camera at each scout's screen. Codes can be scanned in any order, and rescanning never creates duplicates.
3. The lead scout can also **Import files** (from **Download all (JSON)** on a scout's phone) or **Add this phone's entries**.
4. **Export CSV** gives one row per entry, with one 1/0 column per checkbox, for Google Sheets or Excel.

**Live list: every scout's phone updates automatically (needs internet, and the one-time [Live list setup](#live-list-setup)):**
1. Once per competition, on the lead scout's phone: open **Master list** and tap **Start live list (lead phone)**. A join code appears.
2. Each scout opens **Master list** on their own phone and joins once: tap **Scan QR codes** and scan the lead's join code, or type the code (like `abcd-efgh-jkmn`) under **Live list** and tap **Join**.
3. That's it. Whenever the lead's master list changes (scanned QR codes, imports, removals), it uploads within a couple of seconds and every scout's master list updates by itself. The dot by **Live list** is green when up to date.
4. If a phone loses signal, it keeps working from its saved copy. The lead's changes upload, and scouts catch up, as soon as they're back online.

**No internet?** Collecting from scouts by QR works exactly as before. The lead can also tap **Share by QR** (in the Live list box) so scouts scan the combined list, or use **Share as file** (AirDrop, Quick Share, or a message) and have scouts tap **Import files**.

**When the competition is over:**
- On each phone, open **Master list** and tap **End competition**. **Archive** hides the list but keeps it under **Past competitions**, where you can restore it, export its CSV, or delete it. **Delete** removes it for good. You can also delete the phone's own saved sheets and clear the FTCScout rankings in the same step. The partner profile is kept.
- If the lead phone runs a live list, ending the competition there also clears those entries from scouts' live lists. Entries a scout added on their own phone stay. When you're done for the season, tap **Stop live list** on the lead phone (it offers to delete the online copy).
- The day after a competition, the master list shows a reminder to end it. **Keep using it** hides the reminder for that list.
- Scouts can also clear their own saved sheets with **Saved → Delete all**.

The master list's Teams table shows, per team: number of entries, average contribution, partner-potential votes, and how often key actions were seen. Click a column header to sort.

### Partner compatibility (your preferences)

On the master list, **Edit partner profile** lets you say what you want in an alliance partner. Every checklist box, the average contribution rating, and the scouts' partner votes can each get a weight from 0 (ignore) to 5 (matters most). Checklist boxes can be set to **Want** (seen more is better) or **Avoid** (seen less is better, the default for "Drops pieces", "Slow to line up", "Drew fouls / card", and "No auto").

Each team's score (0-100) is the weighted average of the criteria that have scouting data. Criteria with no data are left out, and the team is marked **Partial** with the share of your profile's weight that was covered. **Few entries** means fewer than 3 scouted matches. **Why?** shows each criterion's weight, what scouts saw, and how many points it added. The profile is saved on this device, like the master list.

### Event rankings (from FTCScout)

Enter the season (BIOBUZZ is 2026) and an event code, then tap **Load rankings** to get that event's official qualification rankings (rank, W-L-T, RP, tiebreakers, matches played, npOPR) from [FTCScout](https://ftcscout.org). This needs internet. The last loaded event is saved on this device and shown when offline.

- **Where the data comes from:** FTCScout's public REST API (<https://ftcscout.org/api/rest>): `GET /rest/v1/events/{season}/{code}` and `GET /rest/v1/events/{season}/{code}/teams`. It needs no account or API key, so there is nothing secret to configure.
- **How fresh it is:** not live. FTCScout copies results from *FIRST* and doesn't publish how often, and its responses can be cached for up to 60 seconds. The app shows when it fetched the data and when FTCScout last changed that event, and flags copies older than 15 minutes as possibly out of date.
- Rankings and compatibility are kept apart: the compatibility table shows the FTCScout rank only as a reference column; it never affects the score. Teams at the loaded event with no scouting entries are listed there as "No scouting data".

### Live list setup

Do this once, on a computer, with a Google account the team controls (a mentor's or a team account). It uses Firebase's free **Spark** plan, so there's no credit card or bill.

1. Go to <https://console.firebase.google.com>, click **Create a project**, name it (for example `biobuzz-scouting`), and finish (Google Analytics can be off).
2. **Build → Authentication → Get started → Sign-in method → Anonymous → Enable → Save.** Scouts never make accounts; each phone gets an anonymous ID automatically.
3. **Build → Realtime Database → Create database.** Pick the location nearest you and choose **Start in locked mode**.
4. In the database's **Rules** tab, replace everything with the contents of [`firebase-rules.json`](firebase-rules.json) and click **Publish**. These rules let only the phone that started a live list change it, and let anyone with its code read it.
5. **Project settings (⚙️) → General → Your apps → Web (`</>`)**: register an app (any nickname, no Hosting). Copy `apiKey` and `databaseURL` from the config it shows. If `databaseURL` isn't listed, copy the URL at the top of the Realtime Database **Data** tab.
6. Put those two values in [`sync-config.js`](sync-config.js), then commit and push. Every phone picks it up the next time it opens the app online.

About the key: a Firebase web `apiKey` is not a password. It only says which project to talk to, and it's meant to be in web pages. The rules in step 4 are what protect the data. Never put a service-account key or database secret in this repo.

What anyone can see: entries are readable only by someone who has the live list's 12-character code (there's no list of codes to browse). Treat the code like a team password and don't post it publicly. If it leaks, the lead taps **Stop live list** (deleting the online copy) and starts a new one.

Limits: the free plan allows 100 phones connected at once and 10 GB of downloads a month, far more than a team needs. If the lead phone is lost or reset, it can't change its old list anymore. Start a new live list on another phone and have scouts join the new code.

### Good to know

- **Saving is per device.** Without the live list, nothing is uploaded anywhere and entries move between phones only by QR code or file. With the live list on, the lead phone uploads the master list to the team's own Firebase database. The app also reads public rankings from FTCScout when you tap **Load rankings**.
- **The camera needs https.** Scanning works from GitHub Pages or `localhost`, not from a double-clicked `index.html`. Everything else works from a plain file too.
- **If an entry is edited after it was sent,** save it and send again. The master list keeps the newer version.
- **Print** still produces one letter-size portrait page without the toolbar.

## Development

Plain HTML, CSS, and JavaScript with no build step. Node 18+ is only needed for the dev server and checks.

| File | Purpose |
| --- | --- |
| `index.html`, `app.js` | Scouting sheet: form, field diagram, Save/New entry, saved list, QR sending, print |
| `master.html`, `master.js` | Master list: QR scanner, file import, team summary, CSV export |
| `schema.js` | Checklist groups, ratings, and text fields (a test checks it matches `index.html`) |
| `state.js` | Storage formats, saved-entry list, merging, marker math |
| `transfer.js` | QR transfer format: compress, split into parts, reassemble |
| `report.js` | Team summary and CSV |
| `sync.js`, `live.js`, `sync-config.js`, `firebase-rules.json` | Live list: Firebase REST client (logic, master list UI), the team's project settings, database rules |
| `competition.js` | Sharing the master list by QR or file, ending/archiving a competition |
| `compat.js`, `partner.js` | Partner profile and compatibility scores (logic, master list UI) |
| `ftcscout.js`, `rankings.js` | FTCScout event rankings: API client and offline copy (logic, master list UI) |
| `sw.js` | Service worker for offline use (bump `CACHE_VERSION` when the file list changes) |
| `manifest.webmanifest`, `pwa.js` | Installable app: name, icons, theme color, Install app button |
| `icons/` | App icons: `robot.svg` (vector mascot traced from `robot-source.png`) and the PNG sizes made from it |
| `styles.css` | Screen, small-screen, and print styles |
| `vendor/` | QR libraries (qrcode-generator, jsQR); see `vendor/README.md` |
| `design/` | Phone UI mockup (`mobile-mockup.html` and its PNG) |
| `scripts/serve.js` | Tiny local static server for `npm start` |
| `test/` | Unit tests (Node's built-in test runner) |

```sh
npm start        # local server on http://localhost:5173
npm run check    # syntax check + unit tests
```

### QR transfer format

Entries are JSON, deflate-compressed with the browser's `CompressionStream`, base64url-encoded, and split into parts of up to 380 characters. Each QR code holds `BZ1|<session>|<part>|<total>|<d or j>|<data>`. A dozen typical entries usually fit in one or two codes.

## Game reference

The sheet follows the 2026-2027 *FIRST* Tech Challenge Competition Manual for **BIOBUZZ presented by RTX** (version TU12): <https://ftc-resources.firstinspires.org/ftc/game/manual>.

- **Field diagram:** a schematic of manual Figures 9-2 and 10-2, with the audience at the bottom. It shows the red alliance area on the left and blue on the right, the HIVE structure (a red and a blue HIVE, each with 2 CELLS), the 4 FLOWERS on the walls, and the LOADING ZONES and GARDENS in opposite corners. The red side is columns A-C (left half). The colored routes are examples for a red robot, not official paths.
- **Checklists:** Autonomous (LEAVE, launching, HIVE TIP, PARK), Intake, Shooting (launching into the upward CELL), Endgame (FLOWER nectar and ownership, GARDEN, PARK; FLOWER scoring opens with 60 s left), and Defense.

If a Team Update changes the field, edit the SVG in `index.html`. If you move the field rectangle or a LOADING ZONE, update `FIELD` in `app.js` and `LOADING_ZONES` in `state.js` to match. If you change a checkbox, update `schema.js` too.
