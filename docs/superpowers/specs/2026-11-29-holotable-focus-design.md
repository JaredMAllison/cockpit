# Holotable focus: project index, layer toggles, back navigation

Status: draft, awaiting operator approval. Builds on the screen v1
(`feat/holotable-screen`) and the holotable design (marlin-adr-080).

## Why

Operator: *"Battle plan by project is too cluttered."* *"I need to be able to
sort clusters and focus on specific things."* *"Need back navigation buttons
for clicking through links in reader and maps."*

The Battle plan shows all 215 contacts in 32 project clusters by default. 191
of them are unplotted (144) or derelict (47). That breaks the design's own
anti-goal: *if the default view needs scanning, it has failed the way the
State Map failed.* Clicking through intel links or Reader links today replaces
what was showing, with no way back.

## Goals

1. **Project index** on the Battle plan: every project, toggled visible or
   hidden, sorted so the busy clusters come first.
2. **P1 permanence.** Operator: *"So live signal and p1s get the dot for visual
   permanance?"* Every active P1 project always has a marker on the Battle
   plan. Agreed: a P1 marker cannot be hidden; when focusing on one project,
   the other P1 markers dim to faint outlines instead of vanishing.
3. **Layer toggles** on both maps (Battle plan and Engagement): the legend
   becomes clickable.
4. **Back navigation**: one back button in the Reader (notes followed by link)
   and one on the maps (contacts selected, including through intel links).

## Non-goals and anti-goals

- No new view. The "week view" is the Engagement map (operator correction).
- No sort control. Order is fixed: live signal first, then size.
- Anti-goal: a control strip that itself needs scanning. Controls narrow a
  busy view; the quiet default must not depend on them.
- Anti-goal: a P1 disappearing from the map by any route (out of sight is out
  of mind).

## Approaches

- **Chosen: client-side filtering**, with the backend adding a `projects` list.
  A pure `filters.js` module decides visibility, order, hollow and dimmed
  markers; node-tested like `model.js`. Clicks are instant and the 30 s poll
  never fights the operator's choices.
- Rejected: server-side filtering by query string. Every click becomes a
  round trip, and the poll would re-fetch against stale filter state.
- Rejected: a separate index page. Breaks the one-screen rule (marlin-adr-080).

## Design

**Backend.** `/api/holotable` gains
`projects: [{name, title, priority, status, live, total}]`, built in
`holotable/assemble.py` from the Marlin project rows already fetched.
`live` counts hostile, move, body and blip contacts; `total` counts all
contacts in the project. Every project with an active P1 row is listed even
with zero contacts. "Active P1" means `priority == 1` and status `active` or
`evergreen`; complete projects are excluded.

**Default Battle plan.** Visible: every active P1 project plus every project
with `live > 0`. On the live vault that is 16 of 32 (the active P1s plus three
projects with live signal). Layers: unplotted and derelict off.

**Project index panel** (Battle plan as hero only):

```
┌ PROJECTS ──────────────┐
│ ■ garden         ●3 26 │  lit: shown
│ □ workshop       ●1 22 │  dim: hidden
│ ◇ paperwork          0 │  P1, nothing on its plate (hollow marker)
│ [all] [none] [default] │
└────────────────────────┘
```

- Click a row: toggle the project. A P1's row toggles its contacts only; its
  marker stays.
- Double-click a row: focus. Only that project shows, the camera eases to its
  anchor, other P1 markers dim to faint outlines. Double-click again or
  [default] to leave focus.
- Order: live count descending, then total descending, then name.
  Unprojected contacts appear as one row, "(no project)".

**P1 markers** (Battle plan): drawn at the project anchor. Filled ring when
the project has live contacts, hollow ring when it has none ("P1 with no next
step"). Labelled with the project name, always, even in a tile.

**Layer toggles.** The legend on each map toggles layers. Battle plan defaults:
unplotted and derelict off. Engagement defaults: everything on, as now. The
project index does not apply to Engagement: Engagement is time across
everything, and hiding a project there could hide a hostile. (My call.)

**Persistence.** Saved in `localStorage` as overrides only: the projects and
layers the operator explicitly toggled. Everything else follows the default
rule, so a project that gains live signal tomorrow appears without anyone
having to turn it on. (My call: storing the full visible set would freeze
today's default.) [default] clears the overrides.

**Back navigation.**
- Reader: a history stack of note ids. Following a link pushes; ◀ BACK pops.
  Opening the Reader from ELABORATE starts a fresh trail.
- Maps: a history stack of selected contact ids, shared by both maps because
  selection is shared. Selecting pushes; ESC (deselect) pushes too, so back
  after ESC returns to the last selection. ◀ BACK pops and re-selects.
  Selecting a contact that is now filtered out still works: it shows the
  intel panel, and the dot is shown while selected.
- Both stacks capped at 50 entries. The button is hidden when the stack is
  empty.

## Security

Project names and note titles are untrusted vault text: rendered as React
text children and canvas fillText only, never markup (same rule as v1).
`localStorage` contents are parsed defensively; anything malformed is
discarded and the defaults apply.

## Left to the builder

Exact panel styling (match v1's VT323 palette), marker sizes, how the
double-click focus zoom eases, and the localStorage key name.
