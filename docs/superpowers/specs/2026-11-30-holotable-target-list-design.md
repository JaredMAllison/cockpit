# Holotable target list (design)

Date: 2026-11-30 · Status: approved by the operator · Size: small change

## Intent

The Engagement forecast line reads `TARGETS: 1 OF 4 ON TRACK (1 UNCERTAIN)`, but nothing on the screen says *which* targets those are. Operator: *"Its not clear what is on track and what is not."* The list puts names to the count.

## Goals / non-goals

- **Goal:** tap the forecast line to see every target in range, grouped not on track, uncertain, on track, with when it's due, the reason in plain words, and the next move.
- **Non-goal:** no new window or panel (marlin-adr-080 forecloses panels; this is intel on the one screen). No list on the Battle plan. Nothing outside the sensor ring.
- **Anti-goal:** a list that disagrees with the count, or a long list. It shows only forecast targets (typically a handful), never all contacts: the State Map was "too overwhelming". The list never prompts (marlin-adr-002 allows lists that don't prompt).

## Approaches

1. **Backend names the targets (chosen).** `forecast()` already selects the targets to count them; it also returns `targets: [{id, status}]`, status `off` / `uncertain` / `on`. The screen looks up each contact by id.
2. **Screen recomputes the rule.** Rejected: two copies of the target rule drift, and a list that contradicts the count recreates the confusion this exists to fix.

There was one sensible way; the operator approved it with the design.

## Design

- **Backend (`holotable/forecast.py`):** add `targets` to the forecast payload, ordered off → uncertain → on, then by `days_out` ascending (most urgent first). Classification is exactly the existing count rule: `off` = hostile; `on` = not hostile and kind `route`; `uncertain` = not hostile and not a route. Counts and list come from the same pass, so `len(on) == on_track` and so on by construction.
- **Pure model (`holotable-ui/model.js`):** `targetRows(payload)` → rows of `{id, status, mark, label, when, reason, move}`. `when`: "Nd over" when overdue, "today", weekday within the ring. `reason`: plain words from the contact's `why` measures, e.g. `overdue_days` → "10d over", `hold_silent_days` → "silent hold 18d", `steps_left`+`days_left` → "3 steps, 0 days", `waiting_days` → "waiting Nd", `unscanned` → "not broken down". Unknown measures fall back to `measure value`. `next_move` is not a reason; it is the `move` column.
- **Screen (`holotable-ui/Holotable.jsx`):** the forecast line becomes tappable **only when Engagement is the hero**, with a `▾`/`▴` marker; in a tile, a tap still promotes the tile. Open state is held in the Holotable shell and changed only by the operator's tap (marlin-adr-005, marlin-adr-080); a data refresh re-renders the rows but never opens or closes the list. The list sits under the line at top left, marked `data-map-occluder`. Tapping a row dispatches `select` for that contact, the same as clicking its dot, so the intel panel opens and BACK works.
- **Security:** row text is vault-derived; render as React text only, as for every other vault string on this screen.

## Tests

- Python: `targets` agrees with the counts; the order is off → uncertain → on and by urgency; derelicts and out-of-ring contacts are excluded.
- JS (`tests-js/model.test.js`): `targetRows` order, `when` wording, reason wording including the unknown-measure fallback, and an empty forecast giving no rows.

## Left to the builder

Exact styling (font sizes, colours from the existing palette `C`), the weekday format, and row truncation length.
