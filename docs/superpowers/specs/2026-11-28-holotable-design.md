# The Holotable: design

**Date:** 2026-11-28
**Status:** design approved by the operator 2026-11-28 (*"This looks good."*). Build plan next.
**Decision record:** to be written. It supersedes the cockpit's panel-switching model. One screen replaces panels (operator: *"This is the ADR switch-up you think it is."*).
**Prior work this builds on:** marlin-adr-057 (State Map), marlin-adr-054 (ambient surfaces), marlin-adr-005 (mode is operator-declared), marlin-adr-027 (React via CDN, no build step), ttf-adr-005 (position-based scale), TTF-ADR-011 (Godot rebuild for TTF; considered here, not chosen).

> This repo is public. Examples here are generic on purpose. Real items live in the operator's vault.

---

## Intent

The operator needs to feel like a commander at a battle map: *"I need to feel like Ill hit most of my targets coming up, and tasks that need attention are prominent, and tasks that push me toward objectives are equally so, but distinct."*

The current surfaces don't do this:

- **The State Map (panel five) is built and unused.** *"I dont use the statemap. Its too overwhelming."* Its data was right. Its rendering was everything-at-once, and it showed system plumbing (repos, sync), not mission state.
- **The cockpit is opened only to reach Spellbook** (the ttyd terminal). Panels go unvisited.
- **TTF isn't the default screen and isn't useful as is.** It only knows what gets pushed to it, so it drifts from the vault.
- **Links exist but aren't perceived.** The vault has about 5,600 wikilinks across about 1,076 notes (Loom, 2026-09-08). The operator: *"I dont percieve them. If they are there."* The core of this design is *"the search and linking systems being smooth and visually represented."*

## Goals

1. **One screen that does it all.** It replaces panel switching.
2. **Spellbook is a window on the holotable**, not a separate destination. The operator never goes anywhere to see the system. It surrounds the tool they already open.
3. **A forecast that answers at a glance:** "will I hit most of my targets?" (for example, `TARGETS: 2 OF 3 ON TRACK`).
4. **Hostiles and moves are equally prominent and visibly distinct.** Hostiles are things needing attention: overdue, blocked, a hold gone silent. Moves are things that advance an objective.
5. **A visceral, continuous zoom** between the local engagement (near term) and the battle plan (objectives, trajectories).
6. **Select anything and get intel:** its link neighborhood, brief first, with "elaborate" for the full dossier.
7. **Far-out things are visible coming,** without requiring rigorous dating.
8. **Multi-step routes with multi-day pauses** are first-class.

## Non-goals

- **Not a file browser.** No navigating folders.
- **Not an editor**, beyond the single "plot this contact" action (below) and whatever Spellbook already does.
- **Not a replacement for marlin.py's one-at-a-time push** (marlin-adr-002). This is the ambient awareness surface (marlin-adr-054).
- **No tool the operator must learn or tune.** Optimizing Obsidian's graph view is explicitly out. It must work on open.

## Anti-goals (failure even if it technically works)

- **Everything at once.** If the default view needs scanning, it has failed the way the State Map failed. Quiet background, loud signal, brief first.
- **The system takes the screen.** Only the operator changes the active window. A hostile may pulse in a tile but never grabs the hero (marlin-adr-005).
- **Accuracy that depends on operator discipline.** If the map is only right when dates are entered rigorously, it fails the operator's post-it test (doing the thing must be updating the record). It will quietly drift and lose trust.
- **A new place to go.** A separate app or URL repeats the pattern that failed twice.
- **A maintained copy of the vault.** Everything is derived from live sources, never synced into a second store that can drift (the TTF failure).

## The screen

### Hero and tile ("active window" logic)

Four windows: **Spellbook**, **Engagement** (near term), **Battle plan** (objectives), and **Reader** (below). Exactly one is the **hero**, filling the field. The others are **live tiles** at the edge. Touching a tile makes it the hero, and the previous hero shrinks to a tile. Tiles are live, not screenshots: the forecast line stays readable and a hostile still pulses inside a tile.

```
┌──────────────────────────────────────────┬───────────┐
│                                          │ tile:     │
│   HERO: whichever the operator made      │ engagement│
│   active (Spellbook, Engagement,         ├───────────┤
│   Battle plan or Reader)                 │ tile:     │
│                                          │ battle    │
│                                          │ plan      │
└──────────────────────────────────────────┴───────────┘
```

When the operator is talking to the assistant, Spellbook is the hero and the system sits in view at the edge.

### Zoom

Within Engagement and Battle plan, zoom is continuous (pinch, scroll), not page changes. Engagement is near term, centered on now. Battle plan is objectives and trajectories. Zoom 3 is intel on a selected contact, available from either.

### Layers (the vocabulary; keep it this small)

| Layer | Means | Look |
|---|---|---|
| **Forecast line** | Targets in range: how many are on track | Top of Engagement, always readable |
| **Hostile** | Needs attention: overdue, blocked, hold silent too long | Red, pulsing |
| **Move** | Advances an objective | Cyan vector, equally prominent, distinct shape |
| **Planetary body** | Projects, deadlines, recurring commitments on known trajectories | Amber, on orbits, projected path |
| **Unplotted contact** | Undated item, drifting near its project, no trajectory | Dim, no path |
| **Flotsam** | Drift: inbox lines, stale items | Grey, at the edge |

### Sensor range, not date rigor

- **Dated far-out items** are bodies on trajectories, visible on the battle plan from far away. As they approach they cross a **sensor ring** into Engagement and grow louder, the same idea as ttf-adr-005.
- **Undated items stay on the map** as unplotted contacts near their project. Nothing disappears for lack of a date.
- **Plot on contact:** selecting an unplotted contact offers one action, "give it a date." Dating happens at the moment the operator is already looking.
- **`goal_date` is a deadline, not a work day.** It is never moved by the holotable.

### Routes

A **route** is a multi-step task with waypoints.

- **One task file per route.** The steps are an ordered list in the task body, not separate task files. This is deliberate: separate files spread one thread across the vault.
- Each step is a **move** (the operator's) or a **hold** (waiting on an external party).
- On the map a route is a dotted trajectory. The current step is the contact, completed steps fade behind it, and remaining steps are faint waypoints ahead.
- **A hold is a parked ship with a days-silent counter.** Past a threshold it becomes hostile without the operator having to remember to chase it (precedent: wearable-adr-007's timed hazard).
- **When a hold clears, the route offers the next move.**

### Forecast rule (operator chose the sharper version)

A **target** is a contact with a `goal_date` inside the sensor ring. It is **on track** when the steps left fit in the days left at the assumed pace, holds count as their days-silent allowance rather than work, and nothing on its route is hostile. A squeezed target turns hostile **before** it slips.

- **Steps come from what exists:** unchecked `- [ ]` items in the route. A task without a checklist is one step, and is **unscanned** (below).
- **Pace in v1 is a fixed, adjustable assumption** (default 1 move-step per day). Every target shows its math on selection: "4 steps left, 3 days left, assumes 1/day."
- **Measured pace is v2**, likely derived from vault commit history (when boxes were checked), with no operator logging.
- **Unscanned targets count as uncertain,** never as on track.
- **Update 2026-12-10 (operator):** for targets due tomorrow or later, **today counts** as a day (a Saturday target seen on Thursday has three days, not two). A target **due today** with any move-step left stays hostile (operator ruling 2026-11-28, kept). **Dated steps** (`(by YYYY-MM-DD)`) are scheduled, not paced: see the scan design.

### Scanning ("break things down" for someone who can't hold the small steps)

Scanning is "break it down into small steps," done *with* the operator by the scanner, so the operator never has to hold the steps in their head.

An **unscanned** contact is a radar blip: named, shape unknown. **Scan** is an action on a contact. It produces:

1. **Steps:** the route, with each step a move or a `⏳` hold.
2. **Pinned intel:** relevant notes linked in.
3. **Unknowns:** open questions shown as fog on the route, not guessed steps.
4. **Time anchors:** worked backward from the deadline ("appointment 12/10, so book by 12/03").

The scan is a dialogue. The scanner asks the operator questions and structures the answers (the same skill as Ariel's residue-reconstruction benchmark).

**The scanner is interchangeable. The contract is the task file, not the assistant.** A scan's output is written into the task file in the route format (checklist steps, `⏳` holds, an `Unknowns` list, anchors as dated steps). The holotable only reads and renders that. Any scanner that writes the format works.

- **v1 scanner: Claude, in Spellbook** (operator, 2026-11-28: *"we can do you right now and build ariel later? Going for speed here."*). Delivered as a Claude Code skill run in Spellbook against a task file. How the holotable's Scan button hands off to Spellbook (prefill, clipboard, or similar) is left to the builder.
- **Later scanner: Ariel on a local 8B model** served on the home network. Planned split: code gathers intel from wikilinks and does all date math; the model only proposes steps, unknowns and questions, in a grammar-constrained format. Quality is untested.
- **Choosing the scanner is the operator's call per scan, never automatic** (marlin-adr-077 trust layer).

### Moves (operator: *"That matches my vision."*)

A **move** is the **next move-step of a scanned route**, one per route: the step at the front, not the whole checklist. It is shown only for routes heading for a target inside the sensor ring, or belonging to a P1 project. Everything else stays quiet, as bodies and blips. On a typical day, expect a handful of moves, never dozens.

### Reader (doc viewing)

A fourth window in the hero/tile rotation. It is **not** a vault browser: it opens only from something already selected.

- **From intel:** "elaborate", or tapping a pinned link, opens the note in the Reader as hero. The map shrinks to a tile and marks the current note's position. Following a link inside the note moves the Reader and the marker.
- **During a scan:** Spellbook and the Reader split the hero space. The Reader shows the task file and updates live as the scanner writes steps, unknowns and anchors.
- **Read-only.** Writes go only through Spellbook or the scan.
- **Reuse:** LMF feature 009's reviewed Markdown subset renderer (step anchors, HTML escaping). Note content is untrusted input and must never execute in the page (XSS).

### Intel

Selecting any contact, at any zoom, opens its intel. Intel **is the link neighborhood**: what this item links to and what links to it, plus search hits, drawn as a small branching structure. **Brief first:** title, state, next step, and the three or so nearest links. **"Elaborate"** opens the full dossier. Every number shown answers "why" with its source.

---

## Approaches considered

| Approach | Trade-off | Outcome |
|---|---|---|
| **A. Reshape the cockpit into the holotable** | It's already where Spellbook lives (`buttons/TerminalButton.jsx` already sizes the ttyd iframe in four states). It already holds the State Map data work and a TTF panel. Cost: the panel layout gets rewritten, not tweaked. | **Chosen by the operator.** |
| B. Rebuild TTF as the holotable | TTF has the best time handling (scale by position, float height by time of day). But it's fed by one-way push, doesn't read the vault or links, and Spellbook would have to move in. | Rejected as the host. Its time logic is worth porting. |
| C. A new standalone app | Clean slate, but it's a third place to go, the failure mode. | Rejected. |

### Rendering

| Option | Trade-off | Outcome |
|---|---|---|
| **three.js (WebGL)** | Smooth zoom, glow and pulse across hundreds of objects. Loads as an ES module from a CDN with no build step (fits marlin-adr-027). Path to 3D and VR (WebXR), which the operator named as optimal (2026-07-26). Mainstream, so a second developer can pick it up. Text labels need care. | **Claude's call, operator agreed** (*"Good call."*). Top-down orthographic camera: looks like a flat holotable, can tilt to 3D later without a rewrite. |
| Godot 4 web export | Most power, and the operator's earlier choice for TTF (TTF-ADR-011). But Spellbook can only float on top, not live inside it, which breaks hero/tile. It also adds an export step. Its learning rationale doesn't apply when the operator isn't writing it. | Not chosen. TTF-ADR-011 remains TTF's decision and is not changed by this doc. |
| SVG/DOM (current) | Simplest, ample for the data size. Least visceral, and it's what the State Map used. | Not chosen. |

---

## Architecture

**The backend is the durable part. The frontend must stay cheap to change**, but it decides whether the screen gets used, so it is not an afterthought.

### Backend: the holotable model

A derived model with no store of its own, computed from live sources:

- **Tasks and projects:** marlin's existing endpoints (`MARLIN_TASKS_URL` :7832 `/api/tasks`, `MARLIN_PROJECTS_URL` :7833 `/api/projects`), or the vault directly.
- **Links and search:** Loom (Knowledge Loom). It already holds the wikilink graph and BM25/vector search.
- **Inbox:** `Inbox.md` line count for flotsam.

It emits one record type, a **contact**:

```
Contact
  id           stable (vault path)
  kind         task | project | route | hold | flotsam
  layer        hostile | move | body | unplotted | flotsam   ← derived by a stated rule
  label
  date         goal_date, if any (a deadline)
  trajectory   for bodies: where it is now relative to the sensor ring
  route        for routes: ordered steps [{text, type: move|hold, state, since}]
  project      parent project, if any
  why          [ {measure, value, source} ]   ← every layer assignment explains itself
```

Plus a **forecast**: targets in range, and how many are on track, with the rule stated.

**`layer` is a pure function of measured facts,** stateable in one sentence per layer, and inspectable from the UI (the same discipline as the State Map's `state`).

**Intel** is served on demand per contact: neighbors (outgoing and incoming links), and search hits, with brief and full shapes.

### Known blockers

1. **Loom serves no HTTP.** It is MCP (stdio) only. The cockpit already expects Loom at `http://knowledge-loom:8888`, but per the vault's CLAUDE.md (2026-09-08) that service isn't running. The vendored Loom source and container are on a 2026-05 build, and `docker compose up -d knowledge-loom` would destroy the index. **Off v1's critical path** (see builder-check calls): v1 intel uses wikilinks parsed from the vault. Not re-verified on 2026-11-28.
2. **Route steps have no schema yet.** The task schema (marlin-adr-061, six statuses) has `waiting` but no step structure. Routes need a body format that the backend can parse and that a human can still write by hand.

### Where code lives

The operator's build doctrine is that new logic belongs in the LMF repo as a feature (`~/git/lmf/features/`), with instance config the only instance-specific exception. The holotable model is new logic. **Open for the plan:** whether the model lives in LMF as a feature and the cockpit consumes it, or starts in the cockpit and moves. `~/git/lmf/features/cockpit/` was inspected: it holds only the July per-operator spec, not a migration.

### Development isolation

A second developer (likely for v2) and any agent **build against a scratch vault, never the live one.** Agents have caused data loss by crossing that boundary.

---

## Existing cockpit panels (operator-decided)

| Panel | Fate |
|---|---|
| Quickhacks | **Comes along.** The mode switcher (marlin-adr-005) is one tap on the holotable. ADLs become recurring bodies. |
| Health (service health) | **Folds in** as a quiet edge strip. A failing service is a hostile. |
| Ink Blotter | **Dropped.** Operator: *"I dont use it. If I find a need for one, we can re-visit."* |
| AI Chat | **Dropped.** Spellbook covers it. |
| Vault browser | **Dropped** (non-goal). The Reader replaces the need. |
| TTF belt | **Replaced** by Engagement. TTF's time logic is ported. |

Prod keeps every panel until cutover.

## Decided by the operator

- Approach A: reshape the cockpit.
- One screen. Panels are superseded (decision record to follow).
- Spellbook is in the hero/tile rotation.
- The layer vocabulary and the metaphor mapping (from mockups, *"I like it"*).
- Sensor range plus plot-on-contact instead of date rigor.
- Routes as described (*"This is clean. Good"*).
- Backend first: *"the backend is the important bit, yes?"* Agreed, with the caveat that the frontend decides use.
- three.js for rendering.

## Claude's calls (operator may override)

- Only the operator switches the active window. A hostile never takes the hero.
- Tiles are live.
- Intel is the link neighborhood.
- Top-down orthographic camera for v1.
- Route steps stay inside one task file.

## Builder check: settled as Claude's calls (operator may override)

- **Days silent is measured from a field, not file times or git.** Add `waiting_since: YYYY-MM-DD` to the task schema, set when a task or route step enters `waiting`. File mtimes and git history are fragile under copies and edits. This is a schema change and must update `System/Vault/schemas.md`. *"Blocked"* for v1 means a `waiting` task or hold past its days-silent threshold. No new status is added (marlin-adr-061 stays at six).
- **Route format builds on what's already there.** About 75 live tasks already use `- [ ]` checklists. A route is a checklist in the task body. A hold step is marked with a leading `⏳`, with an optional `(since YYYY-MM-DD)`. Plain checklists parse as all-move routes, so no migration is needed.
- **Plot on contact sets `goal_date` only when it is empty,** through marlin's existing frontmatter-update path, never the cockpit's whole-file `/api/vault/write`. It never changes an existing `goal_date`.
- **v1 intel uses wikilinks parsed straight from the vault.** Search hits come later. Loom HTTP is not on v1's critical path, and the vendored Loom/container is not touched (it would destroy the index).
- **Rollout runs side by side.** It's built and proven on dev (`:9110`, live tree) while prod (`:9100`) keeps the current screen. Cutover is a separate, explicit step. The State Map and TTF panels keep working until then.
- **The model takes an operator parameter from the start** (cheap now, expensive later). A second operator's holotable is not in v1 scope.
- **Code home is `~/git/cockpit`.** `~/git/lmf/features/cockpit/` holds only the July per-operator spec (`spec.md`, feature 002), not a migration of cockpit code. The LMF-feature question for the model stays open for the plan.

## Left to the builder

- Exact visuals: colors, glow, pulse rates, typography (within the layer vocabulary).
- Zoom mechanics and gestures.
- The days-silent threshold default for holds. It must be configurable per hold.
- How the sensor ring radius maps to days. The operator hasn't yet given an example of a far-out item; start with a sensible default and make it adjustable.
- Caching and refresh intervals (the State Map uses 30 s).
- Test strategy, within the operator's standards: integration over mocks, happy path, edge cases, failure modes.

## Mockups

Two throwaway HTML mockups from the session are stored with the operator's images (outside any repo). They are reference only, not a spec.

## Part 2: learning (operator requirement)

🗣️ Operator, 2026-11-28: *"And when we are done, you are going to teach me how the whole thing works."* Then: *"And by done, I mean project complete. Project part 2 is learning."*

**This project has two parts.** Part 1 is building the holotable to completion. **Part 2 starts after part 1 is complete:** the assistant teaches the operator how the whole thing works, in plain terms, at the operator's pace. Part 2 is its own phase, not a step tacked onto the build plan.

**What part 1 owes part 2:** the build should be explainable. That means clear unit boundaries, each with one responsibility, and naming that reads in plain language, so the system can be taught one part at a time. Part 2's shape (sessions, written explainers that survive memory loss, hands-on changes) is designed when part 1 is complete.
