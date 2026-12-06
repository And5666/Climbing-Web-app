# Spray wall — design and build contract

Status: built and running on the desktop PC. 2 Dec 2026.

The spray wall is a third board in Summit Map: a photo-derived vector wall
whose holds are fixed, where climbers set their own problems instead of
following a setter's circuit. The interaction follows the Kilter Board app
(browse → light a problem → log it → set your own), with MoonBoard's simpler
start/finish rules where they fit.

## 1. What the reference apps do

| | Kilter Board app | MoonBoard app |
| --- | --- | --- |
| Board | LED-lit holds on a fixed layout; app lights the climb | LED kit; app lights the climb |
| Browse | Grade / rating / popularity filters, verified climbs, playlists | Grade, benchmark, setup, angle |
| Problem view | Hold diagram with role-coloured rings, stats, attempts/sends | Hold diagram with rings, repeats, grade votes |
| Logging | Attempts, ascents, flashes, stars, grade votes, logbook | Attempts, sends, stars |
| Setting | Tap holds in Create, role selector, draft/publish, edit own | Community sets, moderation |
| Colours | Green start, cyan hand, yellow foot-only, magenta finish | Green start, blue hand, red finish |

The product shape to copy is: one big board, one scrollable problem list,
one sheet for the selected problem, one mode for setting. No page reloads.

## 2. Hold-role colours (exact)

Sampled pixel-for-pixel from the official Kilter Board app's board view
(Play Store and App Store screenshots, 2026) and independently verified in
[spraywall-app-research.md](spraywall-app-research.md). The app screenshot is
authoritative where prose sources disagree: the foot ring is yellow, not
orange, and the hand ring is cyan, not blue.

| Role | Kilter name | Ring colour | Hex |
| --- | --- | --- | --- |
| Start | Start | green | `#33DF4C` |
| Hand | Middle | cyan | `#0CCCF2` |
| Foot only | Foot | yellow | `#FFF700` |
| Finish | Finish | magenta | `#FF00FF` |

Rings are drawn outside the hold silhouette with a dark gap: a 7 px black
halo (`#070C13`) then a 4 px role-colour stroke, radius `r + 8` in the
1584 × 2000 canonical space. This is exactly how the Kilter app rings a
hold: the black gap keeps the neon readable on a light hold.

## 3. Screens

`/spray/` is the only climber page. It has five states, all on the same
board, plus a staff-only board manager at `/spray/admin/`:

1. **Browse** — board fitted to the viewport, problem list beside it on
   desktop and in a bottom sheet on mobile. Selecting a problem lights its
   rings and opens its detail card.
2. **Problem detail** — name, grade, setter, stars, sends, description,
   grade votes, log controls. Opens as a sheet over the board on mobile and
   as a side panel on wide screens.
3. **Create / edit** — role bar (Start, Hand, Foot, Finish), tap holds to
   assign the active role, tap again to clear, undo, name + grade + style,
   save draft or publish. Only the owner or staff can edit the current
   board; drafts are private.
4. **Logbook** — the signed-in climber's sends, flashes (a send on the
   first try) and highest grade, from `GET /spray/api/logbook/`.
5. **Ranks** — the spray wall's own leaderboard for the selected board,
   from `GET /spray/api/leaderboard/`.

Filters: grade range, sort (popular / newest / hardest / easiest), stars,
search, styles (multi-select, OR), sent/unsent and Drafts when signed in.
No clustering: every hold is a real target, and hit testing is
nearest-hold-within-radius, not per-element DOM. A board picker in the
topbar switches between the current board and old boards.

Deep link: `/spray/?problem=<id>` selects that problem on load. For a
published problem the server also renders the problem name, grade, setter and
Open Graph tags, so pasting the link into WhatsApp or Discord previews the
problem. Every published problem card has a **Share** button, and the detail
sheet has one too: native share sheet where the browser offers one, otherwise
copy the link.

## 4. Data model (`spraywall` app)

```python
class SprayWall(models.Model):
    name = CharField(100)
    slug = SlugField(unique=True)
    svg_name = CharField(120)         # imported static build
    svg = FileField(upload_to="spray/walls/")  # admin-uploaded reset
    width = PositiveIntegerField()    # 1584
    height = PositiveIntegerField()   # 2000
    status = CharField(draft/current/archived, default=current)
    is_visible = BooleanField(True)
    created_at = DateTimeField(auto_now_add=True)

class Hold(models.Model):
    wall = FK(SprayWall, related_name="holds")
    key = PositiveIntegerField()      # data-hold-id in the SVG
    cx, cy, r = FloatField()          # canonical px
    fill = CharField(7, blank=True)
    retired_at = DateTimeField(null=True)   # never delete: problems keep history

class SprayProblem(models.Model):
    wall = FK(...)
    name = CharField(120)
    grade = CharField(choices=climbs.models.GRADE_CHOICES)
    setter = FK(settings.AUTH_USER_MODEL)
    status = CharField(choices=draft/published/retired, default=draft)
    style = CharField(choices=powerful/technical/crimpy/slopey/juggy/
                      pinchy/dynamic/endurance, blank=True)
    description = TextField(blank=True)
    created_at, updated_at, published_at

class ProblemHold(models.Model):
    problem = FK(related_name="problem_holds")
    hold = FK(related_name="problem_holds")
    role = CharField(choices=start/hand/foot/finish)
    unique_together = (problem, hold)

class SprayAscent(models.Model):
    # every row is a send; a flash is derived from attempts == 1
    problem, user, attempts, logged_at
    unique_together = (problem, user)

class SprayRating(models.Model):     # 1-5 stars
class SprayGradeVote(models.Model):  # V0-V10
```

A spray problem never enters the circuit leaderboard and never awards
circuit points: self-set problems would wreck that ranking. It gets its own
spray points, leaderboard and stats instead.

## 5. JSON API

All under `/spray/api/`. JSON in, JSON out. Writes require login and the
standard `X-CSRFToken` header; errors are `{"error": "..."}` with 400/401/403.

### `GET /spray/api/board/`

```json
{
  "wall": {"id": 1, "name": "Spray Wall", "width": 1584, "height": 2000,
           "svg_url": "/static/spraywall/wall.<hash>.svg"},
  "roles": [
    {"key": "start",  "label": "Start",  "colour": "#33DF4C"},
    {"key": "hand",   "label": "Hand",   "colour": "#0CCCF2"},
    {"key": "foot",   "label": "Foot",   "colour": "#FFF700"},
    {"key": "finish", "label": "Finish", "colour": "#FF00FF"}
  ],
  "holds": [{"id": 1, "key": 1, "cx": 1285.45, "cy": 21.68,
             "r": 18.69, "fill": "#e9d3ad"}],
  "problems": [ProblemSummary]
}
```

`svg_url` is a `{% static %}` URL, so it is content-hashed and immutable in
production. The client fetches it once and injects it; the DOM `g.hold`
elements carry `data-hold-id` matching `Hold.key`.

### `GET /spray/api/problems/?wall=spray&grade_min=V0&grade_max=V10&sort=popular&q=&stars=0&styles=crimpy,powerful&status=all&limit=40&offset=0`

`ProblemSummary`:

```json
{
  "id": 9, "name": "Crimp Ladder", "grade": "V4",
  "setter": "andre", "setter_avatar": null,
  "status": "published", "style": "crimpy", "style_label": "Crimpy",
  "wall_slug": "spray", "wall_name": "Spray Wall", "wall_is_current": true,
  "stars": 4.2, "star_count": 12,
  "ascent_count": 34, "send_count": 34, "flash_count": 8,
  "my_ascent": {"attempts": 3, "is_flash": false},
  "my_rating": 4, "my_grade": "V4",
  "can_edit": false, "hold_count": 9
}
```

### `GET /spray/api/problems/<id>/`

Summary plus `description`, `holds` (`[{"id": 12, "role": "start"}]`),
`grade_votes` (`[{"grade": "V3", "count": 2}]`) and `recent_ascents`
(`[{"user": "sam", "attempts": 1, "is_flash": true}]`). Every ascent row is
a send. Drafts are visible only to their setter and staff.

### Writes

| Endpoint | Body | Notes |
| --- | --- | --- |
| `POST /spray/api/problems/` | `{name, grade, description, holds:[{id, role}], status}` | owner = request.user |
| `POST /spray/api/problems/<id>/update/` | same | owner/staff |
| `POST /spray/api/problems/<id>/retire/` | `{}` | owner/staff |
| `POST /spray/api/problems/<id>/log/` | `{attempts}` | every row is a send; `attempts == 1` is a flash. The stored style is gone and legacy `{style}` bodies get a 400. |
| `DELETE /spray/api/problems/<id>/log/` | — | clears the ascent |
| `POST /spray/api/problems/<id>/rate/` | `{stars: 1-5}` | 0 or DELETE clears |
| `POST /spray/api/problems/<id>/grade/` | `{grade: "V4"}` | empty clears |
| `GET /spray/api/logbook/` | — | `{totals, recent}` |
| `GET /spray/api/leaderboard/?wall=spray` | — | `{wall, rows, total_climbers}` |

Publish validation: 1–2 start holds, 1–2 finish holds, at least 2 holds,
name 2–120 chars, grade in V0–V10, style optional, no duplicate hold ids,
max 60 holds. Drafts have no finish/start requirement. Creates always land
on the current board; problems on old boards are read-only for climbers.

## 6. Integration with Summit Map

- New nav link **Spray** between Map and Leaderboard, using the same inline
  SVG convention and `current` variable.
- On `/`, a **Spray wall** pill sits over the map stage (next to Fit wall)
  and opens `/spray/`; the wall filter panel gets a matching link. This is
  the "section you can select on the map".
- Reuses `climbs/base.html`, the theme system, and `wall-view.js` for
  pan/zoom. Its own CSS (`spraywall/static/spraywall/spray.css`) and JS, so
  `climbs/style.css` is not touched.
- No new runtime dependency. The vector wall and slim holds JSON are
  committed static/data assets, imported with a management command.
- The wall uses the theme's solid `--bg`; the kickboard shares it and is
  marked by one non-scaling horizontal line. A subtle vignette darkens the
  page edges. With no problem selected every hold is normal; selecting one
  dims the rest (lightly on light themes), and setting mode keeps the
  board fully visible.
- A board picker switches between current and archived boards. Old boards
  are read-only for climbers; their problems and ascents stay attached.

## 7. Assets and import

- `spraywall/static/spraywall/wall.svg` — the SAM 2 muted vector wall (446
  holds) from `projects/spraywall-dev/walls/wall_sam_muted.svg`, built by the
  other session. Re-copy and re-run the import when their border/colour pass
  lands.
- `spraywall/data/holds.json` — slim `{viewBox, holds:[{id,cx,cy,r,fill}]}`.
- `python manage.py import_spraywall` — idempotent upsert of the wall and
  its holds from those two files.
- `python manage.py seed_spray_demo` — dev-only sample problems, idempotent.
- Admin resets: `/spray/admin/` lists every board. Uploading an SVG parses
  each `<g class="hold" data-hold-id="N">` shape into a hold (centre/radius
  from its bounding box), rejects scriptable SVG, and creates the board as
  a draft or current. Staff can make an old board current (revert), move a
  non-current board to draft/archive, and preview drafts. Existing problems
  remain tied to the board they were set on.

## 8. Non-goals for v1

No LED/Bluetooth output (this is the gym's portable wall app, not a Kilter
board controller), no playlists, no beta videos, no live multiplayer, no
circuit scoring. Resets are represented by `retired_at` and new wall rows so
history survives. Data export (the Kilter wipe's lesson) is the first v2
item, not a v1 promise.

## 9. Built

- Django app `spraywall`: models, migrations, JSON API, admin, 43 tests.
- Page `/spray/` with the Kilter-style board, list, detail, create/edit,
  styles and multi-style filter, logbook, spray leaderboard and the four
  role colours. Own CSS/JS; no front-end dependency.
- Nav link **Spray** and two map entry points (the **Spray wall** pill over
  the map and a row in the filter panel).
- Commands:
  - `python manage.py import_spraywall` — idempotent wall + 446 holds.
  - `python manage.py seed_spray_demo` — dev-only sample problems
    (`--clear` removes them).
- Assets refreshed from the spray-wall build:
  `cp ../spraywall-dev/walls/wall_sam_muted.svg spraywall/static/spraywall/wall.svg`,
  regenerate the slim `spraywall/data/holds.json`, then run
  `import_spraywall` again. Components already saved on the wall keep their
  keys, so re-import is safe.
- Dev URL on the PC: `http://192.168.0.215:8000/spray/`.
- Tests: `python manage.py test spraywall` (32) plus the full Summit Map
  suite.

## 10. Reference apps

The market brief is in [spraywall-app-research.md](spraywall-app-research.md):
feature matrix for Kilter, MoonBoard, Stōkt, Crux, Sprai, Retro Flash, Lasso
and The Lab, the verified Kilter ring colours, MoonBoard's foot rules, and the
must-copy vs skip table. The short version: copy Kilter's board/list/setting
flow, not its account and data handling.
