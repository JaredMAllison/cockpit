# Holotable Search (grep) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A top-bar search that greps map contacts and highlights the picked one on both maps; clearing re-centres the maps.

**Architecture:** Pure `holotable/search.py` + a read-only route in `cockpit.py`; a `SearchBox` component in `Holotable.jsx` using the existing selection and scene camera.

**Tech Stack:** Python `http.server`, pytest, React 18 UMD + Babel, three.js scene.

**Spec:** `docs/superpowers/specs/2026-11-29-holotable-search-design.md`

## Global Constraints

- `python3 -m pytest -q` and `node --test tests-js/` green at every commit.
- Substring only; no regex, no paths from the query. Text rendered as text.

## Review Focus

1. A query matching inside frontmatter only (e.g. `status`) must not return every task. Pinned in Task 1.
2. A query with regex or URL characters (`a+b`, `%`, `[x]`, `?`) is literal. Pinned in Task 1/2.
3. Marlin unreachable (no contacts): search returns `[]`, not 500. Pinned in Task 2.
4. Picking a result whose project/layer is hidden still shows the node (selected is always kept). Live check, Task 3.
5. Esc inside the box clears the search but does not also deselect (the global Esc handler deselects). Live check, Task 3.

---

### Task 1: `search()` (pure)

**Files:** Create `holotable/search.py`, `tests/test_holotable_search.py`.

- [ ] Tests (RED): title match before body match; project match; body hit carries the matching line; frontmatter-only text does not match; case-insensitive; literal `a+b` / `[x]`; empty or 201-char query → `[]`; limit 20; a contact with no body still matches by title.
- [ ] Implement; GREEN; commit `feat(holotable): grep search over map contacts`.

### Task 2: `/api/holotable/search`

**Files:** Modify `cockpit.py` (cache bodies with the payload; route). Test `tests/test_holotable_search_route.py` through a real `CockpitHandler` (pattern of `test_holotable_route.py`).

- [ ] Tests (RED): `?q=first` returns the task whose body has "first"; URL-encoded `%2B` is literal `+`; missing `q` → `{results: []}`; Marlin unreachable → 200 with `[]`.
- [ ] Implement; GREEN; commit `feat(cockpit): /api/holotable/search`.

### Task 3: Search box

**Files:** Modify `holotable-ui/Holotable.jsx`, `hooks/api.js` (`fetchHolotableSearch(q)`); `holotable-ui/filters.js` only if a pure helper is needed (`moveCursor(i, n, delta)` for ↑/↓, node-tested).

- [ ] Tests (RED) for any pure helper; implement the box, list, keyboard, pick → `select(id)` + Battle plan camera to the contact; clear → `resetView()` on both maps (scene refs via MapView `resetSignal` prop or equivalent).
- [ ] Live check on a dev server: type a word from a task body, pick it, halo on both maps, intel open; Esc clears and re-centres, selection kept.
- [ ] CHANGELOG; commit `feat(holotable): top-bar search highlights a node from a list`.
