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

The master list's Teams table shows, per team: number of entries, average contribution, partner-potential votes, and how often key actions were seen. Click a column header to sort.

### Partner compatibility (your preferences)

On the master list, **Edit partner profile** lets you say what you want in an alliance partner. Every checklist box, the average contribution rating, and the scouts' partner votes can each get a weight from 0 (ignore) to 5 (matters most). Checklist boxes can be set to **Want** (seen more is better) or **Avoid** (seen less is better, the default for "Drops pieces", "Slow to line up", "Drew fouls / card", and "No auto").

Each team's score (0-100) is the weighted average of the criteria that have scouting data. Criteria with no data are left out, and the team is marked **Partial** with the share of your profile's weight that was covered. **Few entries** means fewer than 3 scouted matches. **Why?** shows each criterion's weight, what scouts saw, and how many points it added. The profile is saved on this device, like the master list.

### Event rankings (from FTCScout)

Enter the season (BIOBUZZ is 2026) and an event code, then tap **Load rankings** to get that event's official qualification rankings (rank, W-L-T, RP, tiebreakers, matches played, npOPR) from [FTCScout](https://ftcscout.org). This needs internet. The last loaded event is saved on this device and shown when offline.

- **Where the data comes from:** FTCScout's public REST API (<https://ftcscout.org/api/rest>): `GET /rest/v1/events/{season}/{code}` and `GET /rest/v1/events/{season}/{code}/teams`. It needs no account or API key, so there is nothing secret to configure.
- **How fresh it is:** not live. FTCScout copies results from *FIRST* and doesn't publish how often, and its responses can be cached for up to 60 seconds. The app shows when it fetched the data and when FTCScout last changed that event, and flags copies older than 15 minutes as possibly out of date.
- Rankings and compatibility are kept apart: the compatibility table shows the FTCScout rank only as a reference column; it never affects the score. Teams at the loaded event with no scouting entries are listed there as "No scouting data".

### Good to know

- **Saving is per device.** Nothing is uploaded anywhere. Entries move between phones only by QR code or file. The only network request the app makes is reading public rankings from FTCScout when you tap **Load rankings**; no scouting data is sent.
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
