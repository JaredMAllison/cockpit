# Cognitive Prosthetic Cockpit

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![JavaScript](https://img.shields.io/badge/javascript-ES6+-yellow.svg)](package.json)

The holotable: one screen for the Marlin/LMF stack (marlin-adr-080). No panel switching, no build step.

![The holotable, with the Engagement radar as the main view](docs/images/holotable-demo.png)

*Demo data: a made-up vault, not a real one. Engagement radar as the main view; Battle Plan and the vault Reader at the side.*

Served by `cockpit.py` (Python `http.server`). `/` serves `holotable.html`. All UI is React 18 via unpkg CDN with Babel standalone, plus three.js for the maps: edit and reload, no compilation.

---

## The screen

Four windows: **Spellbook** (the operator's ttyd terminal), **Engagement** (targets and forecast), **Battle plan** (projects and their contacts) and **Reader** (a note, read-only). One is the hero; the others are live tiles. Only an operator click moves the hero. Windows are positioned, never remounted, so swapping keeps the Spellbook session.

The top bar holds the mode switch, today's ADLs (click one when done; it goes through Marlin's `/done`), flotsam counts and service lights. `DEV` shows when `COCKPIT_ENV=dev`.

The Reader has **COPY TO** on note pages: **Clipboard** (the body without frontmatter, or the selection), **Outbox** (a new `Outbox/` note with a destination you type, the body or the selection, and a link back), **Map** (your words and a link, one line at the end of Open on an open session map; several open maps: you pick) and **Inbox** (your words and a link through the inbox contract, the selection quoted). Spec: LMF `specs/006-reader-copy-to`; route `POST /api/reader/copy`.

A task's intel panel has **SCAN**: it copies `/marlin-scan Tasks/<slug>.md` and puts Spellbook and the Reader side by side while the route is written.

The holotable writes the vault in one place only, and only when the operator asks: **COPY TO** (a new Outbox note, an Inbox capture, or one appended map line; never an edit to an existing note). Every other write goes through Spellbook, the scan skill, Marlin's mode and `/done` endpoints, and plot-on-contact (fills an empty `goal_date` only). Write scope per surface: marlin-adr-045.

---

## Architecture

| File | Role |
|---|---|
| `cockpit.py` | Server: static files (path-traversal protected), `/api/holotable`, `/api/holotable/intel/<note>`, `/api/health`, `/api/operator`, `/api/map`, vault read |
| `holotable/` | Backend: route parser, wikilink index, contact classifier, forecast (counts plus the named target list), assembly |
| `holotable.html` | Page: CDN scripts, hooks, pure modules, then `Holotable.jsx` |
| `holotable-ui/model.js`, `windows.js`, `intel.js`, `filters.js`, `adls.js` | Pure logic, dual export, tested with `node --test tests-js/` |
| `holotable-ui/scene.js` | three.js maps |
| `holotable-ui/Holotable.jsx` | The screen |
| `hooks/usePoll.js`, `hooks/api.js` | Polling hook; fetch wrappers (`HOSTS` maps services to ports) |

Spellbook (ttyd, an unauthenticated shell) listens on loopback only, so the holotable is a screen for the host's own browser: the iframe is `http://localhost:<ttyd_port>` (`/api/operator`). The top bar calls Marlin at `localhost:7832` from the browser for the same reason. Paths with a dot segment (`.git`, ledgers) are never served.

---

## Running

```bash
python3 cockpit.py                       # COCKPIT_PORT, default 9100
python3 -m pytest -q && node --test tests-js/
```

Production runs as a docker image behind nginx basic auth; dev serves a live tree with `COCKPIT_ENV=dev`.

---

## USB package (retired screen)

`deploy/build-jsx.sh` and `deploy/windows/` package the pre-holotable panel screen, which has been removed. They will not build until reworked for the holotable.

---

## Changelog

See [CHANGELOG.md](CHANGELOG.md) for version history.

---

## Upstream services

| Endpoint | Used by |
|---|---|
| `MARLIN_TASKS_URL` (`:7832/api/tasks`), `MARLIN_PROJECTS_URL` (`:7833/api/projects`) | `/api/holotable` |
| `http://localhost:7832/api/state`, `/mode`, `/api/adls`, `/done` | top bar (browser) |
| `MARLIN_STATE_URL`, `VOICE_BASE_URL` (token from `VOICE_BASE_TOKEN_FILE`) | `/api/map` |
