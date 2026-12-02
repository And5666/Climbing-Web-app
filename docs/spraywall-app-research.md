# Spray and training-board apps — research for the Summit Map spray wall

Checked 2 December 2026. Official pages unless marked. Screenshot evidence: `scratch/spraywall-research/kilter-shots/`.

## 1. Current state

Kilter's app is **not dead, but replaced**. Aurora's app went dark on 26 March 2026 after the trademark fight; Kilter shipped its own the same day and is still rebuilding. Support says old accounts are unsupported and old climbs/logbooks return only by exporting from Aurora and filing a claim ([Kilter support](https://app.kiltergrips.com/support), [Climbing](https://www.climbing.com/news/why-the-kilter-board-app-suddenly-disappeared/)). v2.5 (1 Dec 2026) added old-app import ([App Store](https://apps.apple.com/us/app/kilter-board-climbing-app/id6755110303)). It has 100,000+ Play installs, rated **1.5/5 (409 Play ratings)** and **2.2/5 (33 App Store ratings)** — right interaction, poor execution. MoonBoard's app is also 1.4/5 (257): the board and database carry it.

Stōkt is the healthy spray-wall incumbent: v7.0.8, 4.8/5 (986), 800K climbers, auto hold detection plus a desktop editor. Crux, Sprai, Retro Flash and Lasso are live; The Lab is web-only. No spray-wall shutdown confirmed.

| App | Hold map | Browse / filter | Logging | Social | Setting | Access |
| --- | --- | --- | --- | --- | --- | --- |
| [**Kilter**](https://kilterboard.io/) | fixed layouts, LED | grade, rating, verified, setter, sent, holds | attempts/sends, stars, grade votes | follows, comments, likes | tap + roles, drafts, publish | free app; board |
| [**MoonBoard**](https://moonclimbing.com/using-your-moonboard) | fixed setup, LED | grade, benchmark, setup, angle | ascents, stars | global DB, benchmarks | community sets | free app; board |
| [**Stōkt**](https://www.getstokt.com/pricing) | phone scan + editor | grade, style, setter, sent, angle | sends, flashes, attempts, charts | feed, follows, comments | tap-set, feet rules, drafts | free; $3.99–19.99/mo |
| [**Crux**](https://www.cruxapp.ca/en) | auto-scan ~1 s | sent, grade, tags, beta | attempts, sends, repeats, stats | gym feed, beta, leaderboards | tap-set, circuits, imports | free climber; gym plans |
| [**Sprai**](https://getsprai.com/) | one-photo AI | grade, style, angle, sent | sends/projects | lists, ratings, beta | tap-set, drafts, QR | free; Pro ~$35/yr (reported) |
| [**Retro Flash**](https://apps.apple.com/us/app/retro-flash-climbing/id1519582483) | manual, circuits | community walls | sends | community walls | tap-set circuits | free + passes |
| [**Lasso**](https://shinywall.com/en/lasso/) | vendor maps photo | grade, popularity | sends, stats | shared per wall | tap-set | from €60/yr |
| [**The Lab**](https://labspraywall.com/) | manual photo | search, grade | sends, attempts, ratings | comments, beta | tap-set, drafts | free web (unverified) |

Climbers expect free access, a wall map that survives resets, tap-to-set with start/finish and feet rules, attempts/sends/flash, stars and grade votes, share/QR and export. Kilter's wipe made **data loss** the thing users punish hardest; history-destroying resets are second.

## 2. Kilter ring colours — verified

The contract's four values are correct. Exact RGB from the official App Store board screenshot (1280 × 2769) and Play screenshots: `#0CCCF2` 1853 px, `#FFF700` 916 px, `#33DF4C` 301 px, `#FE01FF` 302 px — one JPEG bit off **`#FF00FF`**. Play confirms the same families.

| Role | Kilter name | Hex | Evidence |
| --- | --- | --- | --- |
| Start | Start | `#33DF4C` | exact pixels |
| Hand | Middle | `#0CCCF2` | exact pixels |
| Foot only | Foot | `#FFF700` | **yellow, not orange** |
| Finish | Finish | `#FF00FF` | JPEG-corrected |

Guides disagree: Climb Intel (Nov 2026) says orange feet, The Font says blue hands and purple finish; the screenshot wins. Its UI accent `#0A82FB` is not a hold colour. The ring is a coloured annulus outside the hold with a dark gap, no white outline: the contract's black halo plus 4 px stroke is right. These are the app's ring colours; the physical LEDs are driven from the same roles, but output varies by kit.

## 3. MoonBoard colours and foot rules

MoonBoard uses **green start, red finish, blue for everything else** ([Moon guide PDF](https://static1.squarespace.com/static/5b680ff22714e5a2859144bf/t/5e4422a70c7e7311c6a60ecc/1581523625176/How+to+use+The+MoonBoard.pdf)). Start two-handed, matched if there is one start hold; finish on the top row with both hands controlled for two seconds; matching and heel hooking are allowed ([Moon Climbing FAQ](https://moonclimbing.com/using-your-moonboard)).

Feet are not a colour but a **per-problem rule** with five options: marked holds; marked + screw-ons; screw-ons only; footless + kickboard; footless without kickboard. All kickboard footholds are allowed unless stated. A four-role spray model cannot express "no feet"; MoonBoard parity needs a problem-level foot field.

## 4. Kilter interaction flow to copy

**Browse.** Tabs for Climbers, Climbs, Playlists plus search. A row is grade, 1–5 stars, ascents, name, setter, sent check and liked heart. Default order is popularity. Filters: grade, rating, verified-only, setter, exclude-completed, holds, board fit, tall/wide/full-board; lists are angle-scoped and show `@40`.

**Problem view.** Full-board diagram with role rings, grade range (`V6–V8`), verified logo, stars, ascents, angle, camera and menu. Bottom bar: heart, minus, big check, plus, lightbulb. Release notes say **−/+ adjust today's attempts** and the check records the ascent; no separate flash button, so flash (0 attempts, first send) and repeat are derived. Treat as inference.

**Stars and grades.** Stars are 1–5. Grade is a separate vote; the shown grade is a weighted consensus that can change, with a distribution chart. Grades are angle-specific.

**Setting.** Tap `+`, tap holds, assign Start, Middle, Foot or Finish; tap the bullseye centre to clear ([walkthrough](https://www.facebook.com/kilterboard/videos/2013546442890645/)). Draft, test, name, publish. Drafts sit under your profile; published climbs can revert to draft, or be deleted if unascended — the history-preserving behaviour our `retired_at` model needs.

**Angle, verified, playlists, logbook.** Boards run 0–70° in 5° steps, 40° default; grades change with angle, so sends and filters are angle-scoped. Verified climbs carry a blue logo and filter; they are curated, not crowd-voted. Playlists include automatic Liked Climbs, curated lists, fixed-angle or Mixed playback and badges. Profile: Logbook, Playlists, Climbs; logbook has day/session view and stats.

## 5. Risks and corrections

- Kilter's flow is worth copying, its reliability is not (1.5 on Play, migration incomplete). Our history must be exportable from day one.
- Prose sources conflict; the foot ring is **yellow**. Keep the screenshot evidence so nobody "fixes" it to orange.
- "Foot" is ambiguous: marking every foothold makes the diagram noise. Say **Foot only**, and tell setters feet may use hand holds by default.
- MoonBoard's five foot rules have no home here. Accept the simpler roles for v1, but log the gap before promising parity.

## 6. Must copy vs skip for v1

| Feature | v1? | Note |
| --- | --- | --- |
| Board rings + create role selector | **Copy** | Say **"Foot only"**, not "Foot" |
| Problem list + search/filters | **Copy** | Popularity default; four contract sorts |
| Problem sheet: stats, grade votes, ascents | **Copy** | Board stays visible |
| One-tap log + attempt stepper | **Copy** | Derive flash/repeat |
| 1–5 stars, separate grade vote | **Copy** | Show consensus and spread |
| Drafts, publish, edit/retire own | **Copy** | Block delete once ascents exist |
| Logbook day/session view | **Copy** | Endpoint exists |
| Sent check/dim; liked heart | **Copy sent; skip likes** | Likes imply social |
| Verified climbs, playlists, badges | **Skip** | Curation; stated non-goal |
| Follows, comments, beta, notifications | **Skip** | Social cold-start |
| Angle handling / per-angle grades | **Skip** | Fixed wall; static angle label |
| Bluetooth LED, gym map, AI detection | **Skip** | Non-goals / already solved |
