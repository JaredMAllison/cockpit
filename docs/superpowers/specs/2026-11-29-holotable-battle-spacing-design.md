# Battle plan: fixed P1 positions, no collisions, clickable project names

Status: approved by the operator (*"Yep"*), 2026-11-29. A follow-up to the
holotable focus design (`2026-11-29-holotable-focus-design.md`).

## Why

Operator, on the dev holotable: *"Adding selected projects in the index
crowds all entries to the right side of the field. P1's should stay where they
are regardless of the visibility of other projects."* Turning a project on
also left an empty slot with no name (fixed on this branch, `5d2420b`).
Names and dots pile on each other where projects sit close. Operator asked
for project names to be clickable and for collision avoidance for dots and
names.

## Goals

1. **P1 positions never move because of a toggle.** The outer ring is P1s
   only, evenly spaced. (Operator chose option 1.)
2. **A project the operator turns on** takes its fixed spot on the inner ring
   (`model.projectAnchor`, from its name), as projects shown for live signal
   already do, and gets its name marker there, hollow when nothing live
   shows. No toggle moves any other project.
3. **Dots never overlap**, and **names never overlap names or dots.**
4. **Clicking a project name on the map** focuses that project (same as a
   double-click in the index) and opens the project note's intel panel;
   ELABORATE ▸ shows the project file in the Reader. Clicking the focused
   project's name again ends the focus.

## Non-goals

- Scanning a project (breaking it into tasks). The scan skill is for one
  task file. Seeded as a vault task.
- Changing what the index's click and double-click do.

## Approaches (operator picked 1)

1. **Chosen:** P1s on the outer ring; toggled projects at their fixed name
   spot on the inner ring. Nothing ever moves on a toggle. Two projects can
   land near each other; collision avoidance below handles the overlap.
2. Rejected: toggled projects spaced evenly on a second ring. Less overlap,
   but toggling one shifts the others.

## Design

### Positions (`filters.js`)

- `slotAnchors` spaces **P1s only.**
- Markers: every P1 (as before, never hidden, dims outside focus) plus every
  project the operator turned on, at that project's anchor (its slot if P1,
  else `projectAnchor`).

### Dots (`model.js`, pure, node-tested)

`separate(points, minDist)`: deterministic pairwise relaxation over a fixed
number of passes. Points closer than `minDist` are pushed apart equally
along the line between them (a fixed, id-derived direction when they
coincide exactly). O(n²) per pass; a few hundred dots and a few passes are
well under a frame's budget, and it runs only when the layout changes.

- Battle plan: free movement.
- Engagement: distance from the centre means days, so dots move **only
  around the ring** (angle), never in or out.
- `minDist` covers the largest dot at zoom 1 (Claude's call: 0.06 world
  units).

### Names (`holotable-ui/labels.js`, pure, node-tested)

`placeLabels(items, dotBoxes)`: greedy placement in screen pixels. Items
carry `{ id, x, y, w, h, priority, always }`. Highest priority first:
the selected contact, then project names, then hostiles, then the rest.
Candidates in order: right of the dot, left, above, below. The first spot
that overlaps no placed name and no dot is taken. If none is free, the name
is hidden, unless `always` (selected contact, project names), which takes
its first candidate anyway. Names keep a fixed pixel size at any zoom, so
the scene re-runs placement when the zoom or pan settles or the layout
changes, not every frame.

Text width comes from measuring the text when the label is drawn.

### Clickable names (`scene.js`, `Holotable.jsx`)

- A click first tests project-name boxes (the placed ones, in screen pixels),
  then dots. A hit on a name calls `onProjectClick(key)`.
- `Holotable` handles it: if the project is focused, end the focus and clear
  the selection; otherwise focus it and select `Projects/<key>`. The intel
  panel works for any vault note; a contact-only project with no file shows
  the existing "no such note" text.

## Security

Project names and note titles are vault text: drawn on canvas as text only.
The intel id is built from the project key and goes through the existing
path-guarded intel route.

## Left to the builder

Pass count for `separate`, candidate offsets in pixels, how "settled" is
detected for re-placement.
