# Changelog

## 1.5.0

- The spray wall logs one thing now: a send. Flash, attempt and repeat are
  no longer stored kinds — every log row is a send with a try count, and it
  reads "Flashed" when that count is 1. The migration removes attempt-only
  entries and keeps every existing send and flash as history. One try
  stepper replaces the old style buttons.
- Light spray themes: selecting a climb darkens the unselected holds in
  place instead of fading the whole board to ghosts, and the white cut-out
  ring is half its old thickness. The grade is still baked into the hold
  paint rather than a CSS filter, so the board keeps zooming smoothly.
- The silver climber card is a brushed plate now: fine brush grain,
  mid-scale streaks, a long specular band, a lit top roll-off and a dark
  bottom bevel, on the card page and in the downloaded image.
- Turning the card by touch is reliable on iPhone: the gesture is captured
  on the first movement, a cancelled gesture holds its angle for a beat
  before easing home, and the tilt follows the finger directly (18 degrees,
  faster easing).
- iPhone installed web app: the status bar tints from the theme instead of
  white-on-white on light themes; form controls no longer trigger Safari's
  focus zoom; the app bar clears notch side insets in landscape; an offline
  launch shows a local offline card instead of a dead end; and the card
  download uses the iOS share sheet so the image can actually be saved.
- All eight card metals now have the same layered depth as the silver
  plate, each with its own material: pressed chalk paper, quiet slate
  strata, polished granite, brushed bronze, liquid gold, satin platinum
  with a crisp hairline flare, and a prismatic diamond lit by one long
  light sheet rather than a painted sunburst. The downloaded share card
  copies the same material for every tier.
- New `seed_artificial_set` management command builds a reproducible demo
  setting cycle, and `seed_card_tiers` puts one demo climber per card tier
  on a test leaderboard.
- Summit v1.5.0. Service worker cache v56.

## 1.4.3

- Spray wall on a laptop or desktop: clicking a climb in the docked column
  opens its detail again. The climb bar that carries the detail on a phone
  is hidden at desktop widths, so the detail — sends, rating, grade votes,
  Edit and Retire — had no door: a card click only lit the board.
- Log a send works on desktop. The sheet the phone slides up from the
  bottom was hidden for everything 1000px and wider, so the button did
  nothing there; it is now a centred dialog with the same controls.
- The detail header has previous/next arrows on desktop, where there is
  no climb bar to step through the list, and the docked column drops the
  sheet's close X, which had nothing to close.
- Light themes zoom smoothly. The paper themes graded the whole board with
  brightness/saturation/contrast, and a filter on the zoomed 446-hold SVG
  made the browser re-rasterise it at every zoom step. The identical grade
  is now baked into the holds' paints when the board loads, and the lit
  climb's glow rides its own composited layer, so the resting picture is
  unchanged while light themes cost less to move.
- Summit v1.4.3. Service worker cache v54.

## 1.4.2

- Changed the paper-theme treatment for a lit spray climb: the board now
  simply fades back and the climb is drawn on top at full strength with
  a white cut-out ring on each of its holds. The wash that replaced the
  fade is gone — it turned the hold colours to mud.
- Summit v1.4.2. Service worker cache v53.

## 1.4.1

- The profile page is just Profile now, and it is ordered by what people
  come for: the card, then sharing it, then the collection, then the
  account. The "move your phone" hint and the Diamond year-card note are
  gone.
- Sharing the card is a lit share dock under the card: native share
  where the browser has it, a copied link where it does not, and the
  invite sheet one tap away. The old Invite section at the foot of the
  page is gone.
- The leaderboard podium sits level again — first, second and third are
  one height — but first place keeps the weight: a gold rim, the gold
  number, the bigger face and the gold medal.
- The Main Wall / The Cave switch is a full-width two-up switch on its
  own row, with climb counts on each side, so it reads as the control
  that changes the whole board.
- Card pass: the diamond's bands are hue variables driven by the viewing
  angle, so its blue, lilac and pink slide at different rates as the
  card turns. Both its speck fields are masked to the reflection. The
  granite crystals are denser, crisper and brighter. Platinum loses its
  blue centre, silver loses its baked chrome bands — its shading now
  comes only from the tilt — and gold is unchanged.
- A send link's ring on the map arrives once and is dismissed by the
  first touch; it no longer pulses, and the marker keeps its own border.
- Spray wall, light themes: a lit climb dims the board and stays drawn
  on top of it at full strength, with a heavy white cut-out ring on
  every hold it uses, so a problem reads as a set of holds instead of a
  few thin outlines among 400 others. Dark themes keep their existing
  dim.
- Spray wall: no flash of a second surface behind the climb popup when
  it opens or closes on the board.
- Summit v1.4.1. Service worker cache v52.

## 1.4.0

- New app shell: a desktop app bar and a five-item phone tab bar
  (Map, Spray, Ranks, Forum, You). The phone nav no longer scrolls
  sideways and clips the wordmark, and primary actions stay in thumb
  reach.
- The wall page gains a canvas header with the current set and your send
  progress, an All / Sent / Unsent quick filter over the board, a themed
  scrollbar, and shorter labels. The climb sheet is a centred dialog on
  desktop, keeps one primary Log send action, and shows Share this send
  after a send.
- Ranks is now a compact tabbed table with a pinned your-row, clearer
  medals and an Invite climbers action. Forum gets a page header, a
  quiet sort row and a composer entry instead of a fixed button; sign-in
  and sign-up are one card with a reason to join.
- Inviting is part of the everyday UI without a banner: the share icon
  in the app bar, Invite climbers on Ranks and Invite a climber on the
  profile all open the same sheet with a QR code, copy link and the
  native share sheet where the browser offers one. Climb links carry
  Open Graph previews.
- Temporary review accounts were used only for screenshots and removed.
  The live site and the live database were not touched.
- Spray problems can wear several styles at once. The editor uses
  toggle chips, cards and detail show every label, and the existing
  style filter matches any of them.
- The spray loading skeleton follows the theme and the board vignette
  only appears once the wall is ready; the sheet hides the tab bar.
- The spray leaderboard opens with a podium for first, second and
  third, then a fitted table. Nothing clips on a 390px phone.
- New Summit mark: one summit line and a summit dot. Every app icon,
  the SVG favicon and the Open Graph card are regenerated.
- Tries show as 5+ in the climber card log as well as the climb sheet;
  the API already rejects counts above five.
- The forum is now a discussion feed: title and excerpt are one target,
  cards show grouped comment and like counts, pinned posts get their own
  accent, and the sort says Most discussed instead of Popular.
- The thread page leads with the post and then a proper discussion:
  avatars, relative times, a reply rail for nested comments, and one
  inline composer with a reply chip and character count. Errors are
  inline or toasts instead of browser alerts.
- Starting a post is a proper sheet on desktop and a bottom sheet on a
  phone, with a character count, cancel, and inline error state.
- Relative times use Django's humanize app, so old posts read "2 months
  ago" rather than a long timestamp; the exact time stays in the title.
- The spray wall's phone actions now live in a bottom dock above the
  tab bar (Problems, Logbook, Ranks, Fit, New) instead of a row at the
  top of the board.
- Ring strokes are thinner at fit and no longer recomputed on every
  zoom frame. The full 1.3 MB shaded wall is served on every device;
  merging its shading paths would have to flatten the per-hold lit/dim
  effect, so the detail stays. Layout reads are cached and the board
  gets its own composited layer; a throttled 4× CPU run held 60 fps
  with the full wall.
- Selecting a problem no longer restyles the holds inside the board.
  The wall dims as one composited layer and the selected holds are drawn
  again in the rings overlay, so a tap re-rasters a handful of hold
  groups instead of the whole 446-hold SVG. On the same throttled 4× CPU
  run the lighting change went from 100 ms a frame to 16.7 ms; there are
  no per-hold filters left to composite.
- Light themes keep a light paper wall. Holds are filtered slightly
  darker and outlined instead of turning the whole wall into a dark slab.
- Stats is rebuilt phone-first: a cumulative progress chart, highlights,
  an all-grade pyramid, tries, a 12-week heatmap, weekday rhythm, board
  split, all-time rank percentile, milestones and recent sends, with
  wall/range/metric filters that apply to every section.
- Settings becomes a proper page with a header and theme swatches; the
  profile, appearance, install and account sections use the shared
  card, field and button system.
- Spray style labels now carry their own colour everywhere — cards,
  detail, the editor and the style filter. Grade badges use the printed
  V-grade palette (green V0, orange V1–V2, red V3–V6, black V7+).
- The climber card is a proper mini profile: a larger, wrapping name,
  avatar, three stats, rank pills and the last five sends, with Show all
  to expand. It becomes a bottom sheet on phones.
- Removed filler copy from the forum, Ranks and Settings headers.
- Share links stay plain: the sheet is just “Share Summit Map” with the
  URL and QR, and the shared message is the link (or, for a climb, the
  climb name, grade and wall). Generic slogans are gone from the invite
  sheet, the default meta description and the Open Graph card. Spray
  problem previews now use the shared base tags instead of a duplicate
  set.

- Ranks now gives the top three a podium above the table: bigger
  gold/silver/bronze cards in 2-1-3 order, a crown for the leader,
  points bars, gaps behind the leader and a "You need X pts to break the
  top three" line for signed-in climbers. The table still carries the
  full board.
- Map: Sent/Unsent is a quick marker dimmer, not a Filters badge;
  the fit button is gone, selecting a climb keeps the board centred,
  the wall sits slightly higher, and markers have a larger invisible
  hit halo plus a name tooltip.
- Spray: the topbar and phone dock follow the theme instead of a fixed
  dark shell; the style filter is one scrollable row on phones and the
  problem cards are taller and easier to hit.
- Ranks reads as a season board now: the set/date and totals sit above
  a tie-aware top-three podium; the table starts at rank 4 with a
  correct "Climbs" column, a compact your-position strip and a Set pulse
  card for the set highlights and grade spread. Empty boards explain
  themselves.
- Service worker cache v21.

- The card shine is calculated now, not a blob. JS puts a point light
  and the eye over the card's plane, samples the specular over the face
  every frame and places an elongated glint at the brightest point with
  the highlight's own spread and angle. It sweeps across the face as the
  card turns; a wide second-order reflection follows it.
- The card also shades: the side turning away from the light darkens,
  with the strength rising as the tilt does.
- Every metal carries specular flecks that only glint inside the moving
  reflection, in different amounts per material - chalk barely any,
  through slate, bronze, silver and gold, to platinum. Granite and
  diamond keep their own fields; diamond's prismatic glints are masked
  to the reflection too, so they flare as they drift through it.
- Service worker cache v50.
- Diamond carries the granite speckles too, drifting slowly, with a
  second field of prismatic glints moving the other way. Both animations
  travel exactly one tile, so the loop is seamless and never snaps back.
- Every card's shine is layered now: a main spot, a wide coloured
  bounce, an anamorphic streak and a rim light along the edges, all
  sliding with the reflected tilt angle. Each metal has its own streak
  length, colour and rim.
- Platinum drops the frame and studs. Its detail is in the metal: a
  pearl gradient with a cool iris and a warm bounce, a permanent satin
  sheen, and a longer prismatic streak in the shine.
- Service worker cache v49.
- The podium is stepped again: first sits at the top of the strip, second
  a step lower and third lower again, so the order reads before the
  numbers. Real margins, so the chase line below keeps its place.
- Service worker cache v48.
- A send in a climber's popup and in Stats is a link again: it opens the
  map centred on that climb's marker with a pulsing ring, without
  opening the climb sheet. The new `?focus=<id>` deep link does it.
- Slate's shine is turned down again; it was reading brighter than the
  metal above it.
- Granite is simplified and procedural: a pale stone base, one tiled
  field of randomly placed crystals, and a separate glint field masked
  to the moving highlight that brightens as the card tilts. No photo.
- Platinum gains an engraved inner frame with four studs, marking it as
  the card above silver.
- The card shine moved from calc() gradients to positioned background
  tiles, which also keeps the WeasyPrint render test working.
- Service worker cache v47.
- The card drops the tier name printed twice: the corner tag is gone and
  the footer still says "Gold card".
- Recent sends in Stats and in a climber's popup use the climb's tag
  colour only — white, black, red, green, blue, yellow, orange or
  project — never the grade ladder or the tape name.
- Granite is rebuilt from scratch as one opaque stone surface: solid
  aggregate flecks at five sizes on a solid base, with quartz flakes
  that glint and twinkle. No translucent patches.
- Silver and platinum separated: silver is cool polished chrome with a
  hard narrow highlight, platinum is warm satin pearl with a soft one.
- Diamond has its own glitter field: dense, tiny, prismatic points that
  drift and twinkle, rather than granite's few white flakes.
- Service worker cache v46.
- Diamond gets a louder shimmer: saturated prismatic foil, a stronger
  screen-blended glare, a moving glitter layer and a slow hue drift.
  Platinum is now deliberately colourless pale metal, so the two read as
  different cards.
- Granite is denser and darker, with black mica, white quartz and warm
  feldspar crystals at several sizes; a quartz layer glints as the card
  turns.
- The specular highlight is inverted properly: the reflection now moves
  opposite the tilt, so it is never parked under the finger or cursor.
- Service worker cache v45.
- The spray top bar loses its cast shadow: the floating buttons sat in a
  dark rectangle on the lighter themes.
- Cards, second pass: gold and diamond lose the ray and facet lines and
  become smooth foils and prismatic washes; granite is mottled stone
  instead of confetti; slate is smoothed out. Every tier has its own
  shine pattern — its own glare size, colours and bounce — and the light
  is noticeably stronger.
- The shine is driven by the card's tilt angle now, not the finger. Drag
  or tip the card and the glare moves to where that angle would catch
  the light.
- Only your own card shows the download icon; other climbers' cards are
  for looking at.
- The recent sends in Stats paint their grade pill in the climb's tape
  colour rather than the grade ladder.
- The level-up card and the card collection no longer describe how a
  metal looks; they just name the rank and the points.
- Service worker cache v44.
- Levelling up has a moment: when a send carries your all-time points
  into the next card tier, a metal card drops on screen in that tier's
  finish with a sweep of light and a few sparks, shows the new rank, the
  rank you came from and your points, then steps away. Tap it, press
  Escape or wait seven seconds. Reduced-motion users get the card
  without the animation.
- The rank rings around leaderboard pictures are gone again: avatars are
  plain, as they were. The card tier still shows on each climber's card.
- Service worker cache v43.
- Spray grades get their own ladder: green, lime, chartreuse, gold,
  amber, coral, pink, magenta, purple, indigo, blue for V0–V10. The
  circuit's orange-to-black palette is untouched on the map and boards;
  it just stopped bleeding into the spray wall.
- The spray problem form drops the Visibility dropdown. Save draft and
  Publish already say what happens, so the extra control is gone.
- The climbs sheet clears a stale climb before it opens, so it no longer
  flashes the last problem's grade while the new one loads.
- The search row in the climbs sheet is pulled over the sheet padding
  and stuck to the top of the scroll area: cards can no longer peek
  above it while scrolling.
- A climber's recent sends in the leaderboard popup now wear the climb's
  own tape colour rather than the grade ladder, with black or white
  text picked for the tape.
- Service worker cache v42.
- Climber cards have eight metals now: Chalk, Slate, Granite, Bronze,
  Silver, Gold, Platinum and Diamond. Points thresholds are unchanged
  (the old Tape is now Slate, and Aurora is Diamond with Platinum
  between), but every tier gets its own surface, texture, ink and light
  so no two are mistakable: matte paper, dark tooled stone, speckled
  rock, brushed copper, chrome, radiant gold, pale iridescent platinum
  and prismatic diamond.
- The card is a physical object: it tilts in 3D with the phone's motion
  or a finger drag, and the sheen travels with the light. iPhone asks
  for motion on the first tap; the pointer always works.
- The card no longer mentions a profile photo, and the download button
  is gone from the card: a small download icon sits beside it, on the
  profile page, the public card and the leaderboard popup.
- Leaderboard pictures wear a ring in the climber's card metal, so the
  board shows who has climbed the most at a glance. The podium is
  compact: corner medal, no bar or climb row, one line of caption.
- Card collection tiles use the same metal as the card they unlock.
- Service worker cache v41.
- Paper themes: the wall no longer paints a lighter panel behind the
  holds, so dimming a climb no longer leaves a ghost rectangle showing
  its edges, and the saturation boost that made the holds pastel is
  gone. Dimming on paper greys the board down instead of fading the
  whole layer, so the unlit holds read as guides and the selected ones
  keep their colour.
- The climb list shows one selection border instead of two.
- The spray leaderboard lives in the spray page again: the trophy opens
  a Ranks sheet over the wall with the podium, the table and the points
  rule, and its back arrow or a swipe down closes it. The link to the
  main leaderboard page is gone.
- Service worker cache v40.
- The lit holds get a slightly larger ring that sits further off the
  hold, and the stroke is thinner at fit: at the fully zoomed-out size
  the rings read as outlines rather than fat bands.
- The log sheet drops "A flash is try one" from the hint.
- The map header no longer draws a full-width progress line under the
  caption (it read as the page still loading). Progress is the count and
  a short inline bar sitting together, e.g. 17 / 25 sent ▬.
- Theme pass over the new spray chrome: the New button, the setter's
  Next, the tiny labels and the empty rating stars were measured against
  every theme and adjusted so nothing sits under 4.5:1 (3:1 for icons).
- Service worker cache v39.
- Tries stop at 5+: the log sheet steps 1–5 and shows 5+ from there, so
  nobody has to count to twenty at the wall. Logging a bare attempt is
  gone with it — a climb is either sent or not.
- The climb deck is rebuilt along the lines of the Main Wall and Cave
  climb sheet: grade and name in one header with share beside it, a
  single line of facts (rating, sends, flashes, holds), one Log a send
  button, a compact rating row, a Softer / proposed / Harder grade vote,
  the send list, and About and holds folded away. The duplicate title and
  the stepper arrows are gone.
- The floating buttons over the spray board were unclickable: the top bar
  is click-through so the board can be dragged under it, and the new
  buttons never opted back into pointer events. They do now.
- The install banner steps out of the way while the climbs sheet or the
  log sheet is open.
- Service worker cache v38.
- The spray wall is the page on a phone now. The board fills the screen
  between a slim top bar and one bottom bar that carries the grade, the
  climb name, its sends and a single check to log it, with arrows to
  step through climbs. The climbs sheet slides over the wall only when
  opened; search and filters live inside it. It no longer sits under the
  board taking half the screen.
- Logging is one action with the try count beside it. The old Attempt /
  Send / Flash trio is gone: set the tries with − / + and the single
  button reads Log the flash on try one and Log the send after that.
  Tried it — no send records a bare attempt, Remove my log clears it.
- Setting reads as two steps: pick a role and tap holds with a dock
  that leaves the wall clear, then name, grade, style and publish in
  the sheet. Saving drops back to the wall with the new problem lit.
- The leaderboard and logbook no longer live in the spray page: the
  trophy in the top bar opens Ranks and the book in the climbs sheet
  opens your logbook in Stats.
- The board reopens on the climb you last had selected, per wall, so
  locking the phone mid-session no longer loses your place.
- Forum becomes Chat: /chat/ is a flat community stream with message
  bubbles, author cards, reply links for older threads, a composer and
  a quiet 12-second poll. The `/forum/` views remain for old permalinks.
- Nav and tab bar now say Chat and point at the chat stream.
- Ranks puts the wall switch and a compact invite control in the header
  beside the title, so a phone gets to the board without a full-width
  invite row. The podium lifts first and second slightly above third,
  and the redundant "The chase / Ranks 4 and up" label is gone.
- On phones the map's set/progress line floats over the board instead of
  taking its own bar, leaving more room for the wall.
- Admin tools rebuilt without moving the controls: a shared staff
  header and compact tabs, wall/set quick controls on phones, a cleaner
  set library, a grouped climb editor sheet with fixed header/footer,
  and phone-sized review cards for the leaderboard moderation table.
  Scores, flags, set actions, placement and every API action keep their
  existing hooks.
- Spray fit keeps a small clear strip above the phone dock, so the
  centred wall sits slightly higher instead of finishing flush under
  the bottom bar.
- Spray wall backgrounds now use the theme's own page colour on every
  theme; the light hold outline alone keeps the holds readable, with no
  tint or brightness filter separating wall from stage.
- The forum keeps its threads and composer, but the section is simply
  called Chat now; the temporary flat chat page and its polling were
  removed, and /chat/ redirects to the forum.
- The Ranks podium adds a clearer step between first, second and third.
  The phone map date and climb-count pills get a light accent and a
  translucent backing where the wall runs beneath them.
- Settings opens on a shareable climber card: avatar, totals, best
  grade and ranks, with Share card and Open card. The card picture jumps
  to the photo controls; the public card at /accounts/card/<username>/
  carries its own preview. Hidden climbers stay private.
- The version/contact footer is no longer a bordered box.
- The desktop stats chart is capped and taller so the line no longer
  stretches across the whole page.
- The spray wall uses the supplied muted hold artwork: the same 446
  hold IDs and full shading, with no printed numbers or baked
  background. The theme still supplies the wall and kickboard colour.
- Service worker cache v29.

## 1.3.0

- Added a spray wall: a Kilter-style board where climbers set their own
  problems by tapping holds and assigning Start, Hand, Foot only or
  Finish. Holds are painted with the Kilter app's ring colours:
  `#33DF4C` start, `#0CCCF2` hand, `#FFF700` foot only and `#FF00FF`
  finish.
- Problems can be saved as a private draft or published. Publishing
  needs one or two start holds, one or two finish holds and at least two
  holds. Setters can edit or retire their own problems; staff can edit
  any problem.
- Browse the wall by grade range, stars, search, sort and sent/unsent,
  with drafts kept under the Drafts filter. Problem detail carries
  stars, grade votes and recent ascents.
- Log attempts, sends and flashes per problem, rate 1–5 stars, vote on
  the grade and keep a personal spray logbook. Spray problems are
  personal stats and never score circuit points or enter the
  leaderboard.
- The spray wall has its own nav tab and a Spray wall button on the map
  page. The board is the 446-hold SAM 2 muted vector wall imported from
  `spraywall/data/holds.json`; resets retire holds instead of deleting
  them, so old problems stay readable.
- The wall sits on the page's solid theme background instead of its own
  dark rectangle. With no problem selected every hold is at normal
  strength; selecting one dims the rest.
- Published problems can be shared from the detail sheet or straight from
  a problem card: the native share sheet is used where available, a deep
  link is copied otherwise. Shared links carry the problem name, grade,
  setter and an Open Graph preview.
- Problems now carry a style (Powerful, Technical, Crimpy, Slopey, Juggy,
  Pinchy, Dynamic, Endurance). The style is shown on cards and detail, and
  the filter lets climbers combine several styles at once.
- The spray wall has its own leaderboard, reached from the Ranks button.
  It ranks climbers per board by spray points (10 + 5 × grade, plus a
  5-point flash bonus), with sends, flashes and best grade shown.
- Board resets are managed from Admin → Spray boards: upload an SVG, save
  it as a draft or make it current, move an old board to draft/archive, or
  revert. Problems stay attached to the board they were set on. Climbers
  get a board switcher; old boards are browsable and read-only.
- The wall uses one solid theme colour; the kickboard is marked by a
  single horizontal line, and a subtle vignette darkens the page edges.
  This replaces the dark rectangle and the kickboard's second colour.
- New management commands: `import_spraywall` (idempotent wall and hold
  import) and `seed_spray_demo` (dev-only sample problems).

## 1.2.2

- Logins last 90 days instead of 14, and every request pushes the
  expiry back, so climbers who visit stay signed in. Being away for
  three months is what signs you out now, not the calendar.

## 1.2.1

- Forum comments now show a live character counter and enforce the
  same 2000-character limit in the browser and on the server.
- News is now a forum. Any signed-in climber can start a post with an
  optional title, comment on any post, reply in a Reddit-style thread
  and leave a like. There are no dislikes.
- Forum posts and comments show profile pictures, with the usual
  initials fallback for climbers who have not uploaded one.
- Starting a post and writing a comment both open in a sheet, either
  from the New post / Comment buttons or from any Reply button. The
  "replying to" chip only appears for an actual reply.
- Threads run oldest first, with replies nested under their parent and
  a clear "replying to @username" line plus an indented rail.
- Posts sort by newest, oldest or most discussed, and staff can pin a
  post above every sort order. Staff usernames carry an Admin badge and
  accent colour wherever they appear.
- Post authors can edit or delete their own posts. Staff can edit,
  delete and pin any post, and can delete any comment. Comment authors
  can remove their own.
- The old `/news/` URL redirects to `/forum/`, and existing news posts
  are kept as the first forum posts.
- Stats progress charts fit the card at 12 months and all time. Long
  ranges use short labels and a vertical axis instead of sideways
  scrolling.

## 1.2.0

- Mystery climbs reveal their stored grade after seven days, on the
  next map/leaderboard/climb-detail load. A grade that overlaps two
  circuit bands takes the lower tag (V4 -> green, V1 -> white), and
  every ascent on the climb is re-scored from its tries and the new
  tag. Manual grade/tag corrections re-score the climb too.
- Map: the vertical FILTERS tab is gone. A 44px floating Filters
  button opens a bottom sheet with the set/grade/search controls; on
  wide screens the same panel is a static sidebar with a climb list.
  A Fit wall control restores the default view, and the map's
  scale/pan survives a filter reload.
- Leaderboard: Main Wall / The Cave tabs show one wall at a time,
  remember the last choice and keep the shared URL in step.
- A theme picker is now available to logged-out visitors from the
  nav; it and the profile grid share the same saved choice.
- PWA safe-area support: `viewport-fit=cover` and notch-aware nav
  padding.
- New Notebook theme pair (light "Notebook" and dark "Notebook
  Night", ids `notebook` / `notebook-night`), modelled on the climbelo
  printed-logbook look: cream or warm near-black stock, ink rules,
  serif headlines, mono labels and the red mark. Themes restyle every
  page, preview with `?theme=notebook` (or `notebook-night`), and the
  phone status bar colour now follows the active theme. The old
  `guidebook` / `guidebook-night` ids remain aliases and are migrated
  in local storage.
- Phone nav keeps its icons and original-size labels; staff reach
  Admin tools from their profile instead of a fifth nav item.
- Theme picker buttons are neutral until selected (the accent fill now
  marks the active theme), instead of every option looking chosen.
- App icon corners filled (full-bleed navy, no more white borders
  under the OS mask), PWA set regenerated, and the app is named
  "Summit Map" everywhere (manifest short name, iOS web-app title,
  default page title). Service worker cache bumped to v4 so the
  deploy drops the old icons and manifest once clients pick up the
  fresh worker.
- New app icon (navy/orange "S" + peaks) across the PWA set
  (192/512/512-maskable/180, nav logo, manifest). Service worker
  cache bumped to v2 so the deploy drops the old icons and manifest
  once clients pick up the fresh worker.
- Leaderboard "Share with friends" is the primary accent button now,
  not the muted secondary.
- Profile "Install app" section hides entirely once the app is
  installed (running as the web app, reported installed, or just
  accepted) instead of showing an installed note.
- Install nudge is daily now: logged-in users who ignore it or tap
  "Maybe later" see it again the next day ("Don't show again" stays
  permanent). It never appears inside the installed web app, and
  both Install buttons (the nudge and the profile section) re-check
  whether the app is already installed before prompting.

## 1.1.0

- Draft-set fix: editing a climb (grade, tag, colour, name,
  position) no longer moves it onto the wall's live set — the set
  only changes when the wall itself changes, which re-homes the
  climb onto the new wall's live set as before.
- PWA install: web manifest at `/manifest.webmanifest`, generated
  icons (192/512/512-maskable/180) in brand dark + cyan, and a
  conservative service worker at `/sw.js` (same-origin static
  assets only, HTML never cached). Profile gains an "Install app"
  section (deferred prompt + outcome, iOS Share instructions,
  installed note), and logged-in users get an occasional
  dismissible install nudge (14-day server cadence per account,
  one-per-session client cap, "Don't show again" undoable from the
  profile).
- Leaderboard "Share with friends": dialog with a client-side QR
  code (vendored qrcode matrix, quiet zone, 220px+, download +
  copy-link fallback) encoding the current wall/set URL, plus a
  Share-link action (`navigator.share` with clipboard fallback).
  Works logged out.

- Anti-cheat review stays on one set: ascent-tied flags from other
  sets no longer crowd the board (whole-history patterns stay), and
  repeat findings collapse into one line per rule with a combined
  points total. Calmer thresholds: bulk 4/min, pace 6 per 30 min,
  1.5 min per attempt, grade-pace 1.0 + 0.4/grade, drift margin 0.45,
  cluster gap 60s, community repeat 3, rank-jump 2000 pts/24h,
  peer tries margin 2.5.
- Leaderboards name the set size: per-wall climb totals in the
  header, your sends counted against them, same total on the admin
  review line.
- Tries cost less: multipliers are 1.00 / 0.99 / 0.98 / 0.96 with a
  0.94 floor at 5+, so grade always beats tries — a V8 in 5+ (564)
  outscores a flash V7 (550). V4 flash stays 400, V4 on 5+ is 376
  now. Existing stored points are untouched; `recalc_points`
  re-scores on the new curve.
- Admin editor back on its original pan/zoom + tap handling after the
  shared-module version stopped registering marker taps.
- Hold colours in rainbow order (bold top row, duller below, black /
  brown / neutrals last, Custom picker after) as large grid boxes.
- Edit panel reachable on phones: capped with a vh fallback, swipes
  on it scroll the panel (never the map), opens scrolled into view.
- Main map zooms out a little past the fit-to-wall scale.
- Main map taps only open when the release lands inside the visible
  dot (overlaps go to the nearest centre); taps outside every marker
  open nothing.
- Board Hide/Remove buttons sit in a labelled Actions cell inside
  the table.
- Six new review-only cheat flags: send-rate outliers vs the gym
  distribution, grade-weighted pace floors, flash-rate drift with
  burst pairing, grade-jump velocity, batch-logged session
  clustering, and peer-relative sends-per-visit z-scores.
- Tries cap at 5+: the stepper tops out at 5, the server rejects
  higher, and everything 5 and over displays as 5+. Scoring already
  floored there, so old higher rows keep their points.
- Admin edit panel is a bottom sheet like the map's: slides up into
  view on open, grabber drags it down to dismiss, form scrolls
  inside without ever moving the map.
- Main map colliders are exactly the marker dots (fat halo removed);
  overlaps open the topmost marker, taps outside open nothing, and
  no tap box or focus ring flashes in Chromium.
- Admin pan bounds match the main map's overscroll give.

## 1.0.0

First versioned release.

- Points: tries matter only a little now — `grade_base × tries
  multiplier` (1.00 / 0.96 / 0.93 / 0.91 / 0.90 floor at 5+), with
  three grade modes (`flat`, `gentle` default, `linear`) and the tries
  table in one settings block. V4 flash = 400, V4 on 5+ tries = 360.
  Official grade only; mystery/unrated stay flat. New `recalc_points`
  command recomputes every ascent from stored grade + tries.
- Map zoom/pan rebuilt as one shared module (`wall-view.js`) for the
  main and admin pages: single transform on the photo+overlay
  container, zoom around pointer/pinch centre, clamped pan, constant
  on-screen tap targets, double-tap zoom.
- Tapping a climb opens that climb (admin mechanism); the close-climb
  chooser is removed. Hovered/pressed markers come to the front.
- Admin markers clamp inside the photo while dragging and on save
  (server too); `clamp_markers` fixes existing strays. Coordinates
  unchanged.
- Hold colours: every shade visible at a glance in family-grouped
  swatch grids (47 presets) + Custom hex entry. Boards/stats/logs
  show names, never raw hex. Grade text picks black/white for
  contrast.
- Logging a send updates the sheet and markers in place (no reload);
  marker taps open the tapped climb (pointer capture waits for a
  real drag; taps hit-test the visible dots, never paint order).
  Both pages stay usable if the zoom module fails to load. Admin map
  orders first on phones.
- Admin markers use the map's tap mechanism (release within 12px /
  600ms opens; drags save). Fixed a hang when a stored colour sat
  outside the palette, and disabled double-tap zoom on the editor.
- Wall nudges 96px per side zoomed out. Odd-hours flags follow gym
  hours 10:00–22:00. Review tables scroll instead of running
  off-screen.
- Anti-cheat flags (staff only, never auto-punishing, never visible
  to users): ascent audit ledger, 8 rules in one config dict,
  suspicion badges + review actions on the board admin page, void /
  hide / restore with logged notes, per-user climb log page with CSV,
  `recompute_flags` command. Tries validate 1–99 with rate limiting.
- Profile: Log out moved here (POST + CSRF); footer shows the version
  and a feedback contact.
