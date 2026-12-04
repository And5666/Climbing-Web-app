<p align="center">
  <img src="climbs/static/climbs/icons/icon-192.png" width="84" height="84" alt="Summit Map app icon">
</p>

<h1 align="center">Summit Map</h1>

<p align="center">
  Every problem on the wall, mapped, logged and ranked.<br>
  A small web app for a climbing wall and the people who climb on it.
</p>

<p align="center">
  <a href="https://summit.andw.net"><b>summit.andw.net</b></a><br>
  <sub>Current release: <b>v1.4.1</b></sub>
</p>

<p align="center">
  <img alt="Django 6.1" src="https://img.shields.io/badge/Django-6.1-0C4B33?logo=django&logoColor=white">
  <img alt="Python 3.12" src="https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white">
  <img alt="Installable PWA" src="https://img.shields.io/badge/PWA-installable-5cc3e6">
  <img alt="No build step" src="https://img.shields.io/badge/frontend-vanilla%20JS-f7df1e">
</p>

<p align="center">
  <img src="docs/screenshots/map.png" alt="The wall map with every climb pinned in place" width="100%">
</p>

## What it does

The wall has two boards — **Main Wall** and **The Cave** — and a full
circuit of problems on each. Summit Map keeps a live picture of that,
and of everyone climbing it.

- **The wall, mapped.** Every climb sits on an interactive outline of
  the board, exactly where it is on the wall. Filter by sent, unsent or
  grade, and read the tape colour at a glance.
- **Log your sends.** Tick a climb off and see your points, then compare
  with the rest of the wall on the per-board leaderboard.
- **Grades you can argue with.** Community grade votes, star ratings and
  comments on every problem.
- **A forum for the wall.** Any signed-in climber can start a post,
  comment, reply to a climber or leave a like. Posts sort by newest,
  oldest or most discussed, and staff can pin the important ones and
  keep the discussion tidy.
- **Setters' tools.** Build a set as a quiet draft, place and edit climbs
  on the board, activate the set when it goes up, review flags and void
  ascents — all without touching Django admin.
- **A spray wall.** A Kilter-style board where climbers set their own
  problems: tap holds, assign Start, Hand, Foot only or Finish, give it a
  style, save a draft or publish it, and log attempts, sends and flashes.
  Style filters can combine — pick Crimpy and Powerful to see both — and
  the spray wall has its own climber leaderboard. Progress, ratings and
  grade votes are personal; spray problems never enter the circuit
  leaderboard. On the paper themes a selected problem gets its own
  misted-board treatment, so the holds of the climb read at a glance.
- **Board resets that keep history.** Staff upload the new wall SVG in
  Admin, take a new board live, move one back to draft or revert to an old
  board. Climbers switch between the current and old boards; old boards are
  read-only but keep every problem and ascent attached to them.
- **Your own stats.** Sends, points and best grade over 6 months,
  12 months or all time, per wall.
- **A climber card.** Eight metals — chalk, slate, granite, bronze,
  silver, gold, platinum and diamond — earned on all-time circuit
  points. The card is a physical object: it tilts, a calculated specular
  reflection sweeps across the face as you turn it, and each metal has
  its own grain, flecks and colour of light. Your profile page carries
  the card, the collection, and one tap to share it.
- **Installable app.** A real PWA — home-screen install with the
  "Install app" button on your profile, plus a QR code and share link on
  the leaderboard.
- **Nine themes**, mobile first, and no CDN or frontend build step:
  plain templates, CSS custom properties and vanilla JS.

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/leaderboard.png" alt="Leaderboard for both walls"></td>
    <td width="50%"><img src="docs/screenshots/forum.png" alt="Forum page with posts, sorting and likes"></td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/screenshots/spray.png" alt="The spray wall with Kilter-style green, cyan, yellow and magenta role rings"></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/profile.png" alt="The profile page: the climber card, sharing it, and the card collection"></td>
    <td><img src="docs/screenshots/card.png" alt="A diamond climber card with its prismatic foil and specular glints"></td>
  </tr>
</table>

<p align="center"><sub>Leaderboard: points, sends and places for each wall &nbsp;·&nbsp; Forum: posts, pins and comments &nbsp;·&nbsp; Spray wall: the selected problem lit in the Kilter role colours, with its style and Share button &nbsp;·&nbsp; Profile: the card and how to share it &nbsp;·&nbsp; The diamond card</sub></p>

## Stack

| Layer | Choice |
| --- | --- |
| Backend | Django 6.1 on Python 3.12 |
| Database | SQLite (one file, backed up with the volume) |
| Static files | WhiteNoise, hashed and compressed at build time |
| Frontend | Django templates, CSS custom properties, vanilla JS — no framework, no bundler |
| Server | Gunicorn in a single non-root container |
| Ingress | Cloudflare Tunnel — no ports open on the LAN or the internet |

## Run it locally

Python 3.12 or newer is assumed.

```sh
git clone https://github.com/And5666/Climbing-Web-app.git
cd Climbing-Web-app

python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt

python manage.py migrate
python manage.py createsuperuser
python manage.py runserver
```

Then open <http://127.0.0.1:8000>. Debug mode is on by default
(`DJANGO_DEBUG=True`), so static files and tracebacks just work.

Run the test suite — 290 tests across the wall, the spray board and
accounts:

```sh
python manage.py test
```

`requirements-dev.txt` adds WeasyPrint and the other local-only extras;
the container only needs `requirements.txt`.

## Deploying

The whole app is one container. See [DEPLOY.md](DEPLOY.md) for the full
walkthrough: generate a secret key, `docker compose up -d`, point a
Cloudflare Tunnel at `127.0.0.1:8000`, and migrations run on boot.
The database and uploaded avatars live in the `summit-data` volume.

## Project layout

```
summit_map_project/   settings, root URL configuration
climbs/               the wall: map, climbs, sets, leaderboard, forum,
                      manifest, service worker, setters' admin tools
spraywall/            the spray wall: vector board, holds, problems,
                      ascents, JSON API and the Kilter-style client
accounts/             profiles, personal stats, install-prompt endpoints
docs/screenshots/     the images in this README
Dockerfile            python:3.12-slim, non-root, collectstatic baked in
docker-compose.yml    one web service plus the data volume
DEPLOY.md             deployment notes
```

## How the wall works

- Grades run **V0–V10**; each tape colour is a circuit covering a band of
  grades (white easiest, orange hardest), with **project** and
  **mystery** as special cases.
- A **mystery** climb can be any grade, and its true grade stays hidden
  until the setters reveal it the following week.
- Only one set is live per wall. New sets start as drafts, so the wall
  can be stripped and rebuilt without disturbing the live map.
- Points come from the climb's official grade, with a small bonus for
  fewer tries, so the leaderboard rewards difficulty, volume and flashes
  together. Community grade votes never change the score.
