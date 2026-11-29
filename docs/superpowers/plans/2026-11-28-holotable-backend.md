# Holotable Backend (v1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Serve the holotable's model, meaning contacts, routes, the forecast and per-contact intel, as read-only JSON from the cockpit, derived live from Marlin and the vault.

**Architecture:** A new `holotable/` package in the cockpit. Pure functions turn Marlin task and project rows, task bodies and note texts into contacts, with one I/O layer in `cockpit.py` that fetches and reads. Frontmatter comes from Marlin (no second frontmatter parser, per `statemap/work.py`'s rule). Bodies and wikilinks are read from vault files. Nothing is stored.

**Tech Stack:** Python 3 standard library, pytest. The cockpit's existing `http.server` handler. Marlin's `webhook.py` (one field added).

**Spec:** `docs/superpowers/specs/2026-11-28-holotable-design.md`

**Scope:** backend only. Later plans: (2) the three.js screen with hero/tile and Reader, (3) the scan skill and the plot-on-contact write endpoint, (4) cutover. This plan writes nothing to the vault except the schema doc in Task 1.

## Global Constraints

- **`cockpit` is public** (`marlin` was made private 2026-11-28). Tests and fixtures in both use invented data only. No real names, places, health or housing details.
- **Read-only:** no endpoint in this plan writes to the vault.
- **Derived, never stored:** no cache file, no database. In-memory cache only, with a TTL of 30 s (matching `STATEMAP_CACHE_TTL`).
- **Defaults** (in `holotable/config.py`, adjustable): `RING_DAYS = 7`, `PACE_STEPS_PER_DAY = 1`, `HOLD_CHASE_DAYS = 7`.
- **`goal_date` is a deadline.** Nothing here moves or writes it.
- **Six statuses stay six** (marlin-adr-061). No new status.
- **Degrade, never blank:** Marlin unreachable means `stale: true` with a reason, never an empty map that reads as healthy (the `_state_map_payload` pattern).
- **Operator-aware:** `build_holotable` takes `operator: str` and echoes it in the payload. No filtering by operator in v1.
- **Dev only:** run on `:9110`. Prod (`:9100`) is not deployed by this plan.
- **Isolation:** tests use `tmp_path` vaults, never the live vault.

## Review Focus

1. **A task file that's missing or unreadable** between Marlin's fetch and the body read (renamed, deleted, permission error). Expected: the contact is still emitted, as an unscanned blip, with `why` noting "body unreadable". No crash. → test in Task 6.
2. **Malformed dates:** `goal_date: TBD`, `(since soon)`, `waiting_since: 2026-13-40`. Expected: that date is ignored and `why` records it. The contact never crashes the payload. → tests in Tasks 3 and 5.
3. **Checklist variants:** `[x]`/`[X]` both count as done. Indented sub-items are notes, not steps. `* [ ]` counts like `- [ ]`. A checklist inside a fenced code block is not a route. → tests in Task 3.
4. **Wikilink variants:** `[[note|alias]]`, `[[note#heading]]`, `[[Folder/note]]`, embeds `![[image.png]]` (excluded), links inside code fences (excluded), and links to notes that don't exist (kept as unresolved, never crashing). → tests in Task 4.
5. **Intel path abuse:** `../`, absolute paths, non-`.md` files and nonexistent notes. Expected: 403 for anything outside the vault, 404 for missing or non-`.md`. → test in Task 7.

---

### Task 1: Document the route format and `waiting_since` in the vault schema

**Files:**
- Modify: the vault's `System/Vault/schemas.md` (Task section). Vault repo: commit on the current `vault/` session branch.

- [ ] **Step 1: Add `waiting_since: YYYY-MM-DD  # optional; set when status becomes waiting` to the Task frontmatter block,** next to `available_from`.
- [ ] **Step 2: Add a "Routes" subsection under Task.** Its rules: a route is the task body's top-level checklist (`- [ ]`, `- [x]`, `* [ ]`). A step whose text starts with `⏳` is a hold, otherwise it's a move. A hold may carry `(since YYYY-MM-DD)` and `(chase Nd)`. Indented items are notes. A `## Unknowns` section's bullets are the route's open questions. A task with no checklist is unscanned.
- [ ] **Step 3: Commit:** `git commit -m "schemas: route format + waiting_since (holotable)"`

### Task 2: Marlin exposes `waiting_since`

**Files:**
- Worktree: `git -C ~/git/marlin worktree add .worktrees/holotable-waiting-since -b feat/waiting-since main`. Marlin's checkout is on another branch, so don't use it.
- Modify: `webhook.py`, `task_row()`
- Test: `tests/test_task_index_api.py`

**Interfaces:**
- Produces: every `/api/tasks` row gains `"waiting_since": str | None`.

- [ ] **Step 1: Write the failing test** `test_task_row_exposes_waiting_since`: `fm = {"type": "task", "title": "Call the clinic", "status": "waiting", "waiting_since": "2026-11-20"}` gives `row["waiting_since"] == "2026-11-20"`. A second assertion: the field is absent from frontmatter, so `row["waiting_since"] is None`.
- [ ] **Step 2: Run** `python3 -m pytest tests/test_task_index_api.py -v`. Expected: FAIL, KeyError `waiting_since`.
- [ ] **Step 3: Add `"waiting_since": s("waiting_since"),` to the dict in `task_row`.**
- [ ] **Step 4: Run** `python3 -m pytest tests -q`. Expected: all pass.
- [ ] **Step 5: Commit** `feat(tasks): expose waiting_since in /api/tasks rows`. Open a PR and squash-merge (code branch). Don't restart the live webhook until the operator says so.

### Task 3: Route parser

**Files:**
- Create: `holotable/__init__.py` (empty), `holotable/routes.py`
- Test: `tests/test_holotable_routes.py`

**Interfaces:**
- Produces: `parse_route(body: str) -> list[dict]`. Each step is `{"text": str, "type": "move" | "hold", "done": bool, "since": date | None, "chase_days": int | None}`, in order. An empty list means unscanned.
- Produces: `parse_unknowns(body: str) -> list[str]`. The bullets under a `## Unknowns` heading, up to the next heading.

- [ ] **Step 1: Write failing tests**, each asserting the exact output:
  - `test_plain_checklist_is_all_moves`: `"- [ ] book\n- [x] call"` gives 2 moves, done `[False, True]`.
  - `test_hourglass_marks_a_hold_with_since_and_chase`: `"- [ ] ⏳ referral (since 2026-11-20) (chase 5d)"` gives a hold with `since == date(2026,11,20)` and `chase_days == 5`, and the text is `"referral"` (markers stripped).
  - `test_capital_x_and_star_bullets`: `"* [X] done one"` gives one done move.
  - `test_indented_items_are_notes_not_steps`: `"- [ ] a\n    - [ ] sub"` gives 1 step.
  - `test_checklist_in_code_fence_is_ignored`: a fenced block containing `- [ ] x` gives `[]`.
  - `test_bad_since_date_is_dropped`: `"- [ ] ⏳ wait (since soon)"` gives a hold with `since is None`, and no exception.
  - `test_no_checklist_is_unscanned`: `"Just prose."` gives `[]`.
  - `test_unknowns_section`: `"## Unknowns\n- fasting?\n- covered?\n## Notes\n- x"` gives `["fasting?", "covered?"]`.
- [ ] **Step 2: Run** `python3 -m pytest tests/test_holotable_routes.py -v`. Expected: FAIL, import error.
- [ ] **Step 3: Implement both functions in `holotable/routes.py`** with a line scanner that tracks fenced code (```` ``` ```` toggles). A step matches `^[-*] \[( |x|X)\] (.*)$` at column 0. Markers are found with `\(since (\d{4}-\d{2}-\d{2})\)` and `\(chase (\d+)d\)`, then stripped, and `date.fromisoformat` failures give `None`.
- [ ] **Step 4: Run tests.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(holotable): route and unknowns parser`.

### Task 4: Wikilink index

**Files:**
- Create: `holotable/links.py`
- Test: `tests/test_holotable_links.py`

**Interfaces:**
- Produces: `extract_links(text: str) -> list[str]`. Raw link targets, with alias and `#heading` stripped, embeds (`![[`) and code fences excluded, de-duplicated in order.
- Produces: `build_link_index(notes: dict[str, str]) -> dict[str, dict]`. Takes `{vault_rel_path_without_md: text}` and returns `{note_id: {"out": [note_id or "?raw"], "in": [note_id]}}`. A target resolves by exact path, else by unique filename stem (case-insensitive). Unresolved targets appear in `out` as `"?" + raw` and never in `in`.
- Produces: `load_notes(vault: Path) -> dict[str, str]`. This is I/O: every `*.md` under the vault, skipping `_backup/` and dot-folders, read as UTF-8 with `errors="replace"`.

- [ ] **Step 1: Write failing tests:**
  - `test_alias_and_heading_are_stripped`: `"[[Projects/lmf|LMF]] and [[note#Part]]"` gives `["Projects/lmf", "note"]`.
  - `test_embeds_and_fenced_links_are_excluded`: `"![[img.png]]\n```\n[[code]]\n```\n[[real]]"` gives `["real"]`.
  - `test_index_resolves_by_stem_and_builds_backlinks`: notes `{"Tasks/a": "[[b]]", "Projects/b": "x"}` give `index["Tasks/a"]["out"] == ["Projects/b"]` and `index["Projects/b"]["in"] == ["Tasks/a"]`.
  - `test_unresolved_target_is_marked_not_crashing`: `{"Tasks/a": "[[ghost]]"}` gives `out == ["?ghost"]`.
  - `test_ambiguous_stem_is_unresolved`: two notes with stem `b` in different folders, and `[[b]]` gives `"?b"`.
  - `test_load_notes_skips_backup` (tmp_path): `_backup/x.md` is not loaded, `Tasks/y.md` is.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Use a stem-to-paths dict for resolution, O(total links).
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(holotable): wikilink extraction and link index`.

### Task 5: Contact classification

**Files:**
- Create: `holotable/config.py`, `holotable/contacts.py`
- Test: `tests/test_holotable_contacts.py`

**Interfaces:**
- Consumes: `parse_route` and `parse_unknowns` (Task 3). Marlin task rows (fields as listed in `task_row`, plus `waiting_since` from Task 2). Project rows with `slug`, `title` and `priority`.
- Produces: `classify(task: dict, steps: list[dict], unknowns: list[str], projects: list[dict], today: date, cfg: dict) -> dict`, a contact with keys exactly `{"id", "kind", "layer", "label", "date", "trajectory", "route", "unknowns", "project", "move", "why"}`.
  - `id` = `task["external_id"]` without `.md`. `kind` = `"route"` if `steps`, else `"task"`.
  - `date` = the ISO `goal_date` or `None`. `trajectory` = `{"days_out": int, "in_ring": bool}` or `None`.
  - `move` = the text of the first undone move step, or `None`.
  - `why` is a list of `{"measure", "value", "source"}`.
- `cfg` keys: `ring_days`, `pace`, `chase_days` (from `config.DEFAULTS`).

**Layer rule** (first match wins, and each match appends its `why`):
1. **hostile** if any of these hold: `goal_date < today` (overdue). A hold is undone with `since` and `today - since > (chase_days or cfg.chase_days)` (a silent hold). `status == "waiting"` with `waiting_since` and the same threshold. The target is in the ring, scanned, and `ceil(undone_moves / pace) > days_out` (squeezed). Holds don't count toward `undone_moves`.
2. **move** if scanned, `move` is not None, and either in the ring or the project's priority is 1.
3. **blip** if unscanned and in the ring.
4. **body** if it has a valid `goal_date`, or `recurrence` is set.
5. **unplotted** otherwise.

- [ ] **Step 1: Write failing tests,** one per rule plus edges, with `today = date(2026, 12, 1)` and an invented project `{"slug": "garden", "title": "Garden", "priority": 1}`:
  - `test_overdue_is_hostile`: `goal_date "2026-11-30"` gives hostile, with a `why` measure `"overdue_days"` of 1.
  - `test_silent_hold_is_hostile`: hold since `2026-11-20`, default chase 7, gives hostile (`"hold_silent_days"` 11).
  - `test_hold_chase_override`: since `2026-11-28`, `chase_days 2`, gives hostile. The same with chase 5 isn't hostile.
  - `test_waiting_task_past_threshold_is_hostile`: `status "waiting"`, `waiting_since "2026-11-20"`.
  - `test_squeezed_target_is_hostile`: goal 2 days out, 3 undone moves, pace 1, gives hostile (`"steps_left"` 3, `"days_left"` 2).
  - `test_in_ring_scanned_is_move_with_next_step`: goal 5 days out, steps `[done a, undone b]`, gives move, with `move == "b"`.
  - `test_p1_project_route_out_of_ring_is_move`: goal 30 days out, project Garden (priority 1), gives move.
  - `test_unscanned_in_ring_is_blip`.
  - `test_far_dated_is_body`, and `test_recurring_undated_is_body`.
  - `test_undated_is_unplotted`.
  - `test_bad_goal_date_is_unplotted_with_why`: `"TBD"` gives unplotted, with a `why` noting the invalid date.
  - `test_contact_has_exact_keys`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement `config.DEFAULTS = {"ring_days": 7, "pace": 1, "chase_days": 7}` and `classify`.** The project matches by slug, else by case-insensitive title (as `statemap` does since the 2026-09-04 fix).
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(holotable): contact classification with stated layer rule`.

### Task 6: Forecast and payload assembly

**Files:**
- Create: `holotable/forecast.py`, `holotable/assemble.py`
- Test: `tests/test_holotable_assemble.py`

**Interfaces:**
- Consumes: `classify` (Task 5), and `parse_route`/`parse_unknowns` (Task 3).
- Produces: `forecast(contacts: list[dict]) -> dict` = `{"in_range": int, "on_track": int, "uncertain": int, "rule": str}`. A target is a contact with `trajectory.in_ring` and a valid date (overdue counts as in range). On track means it isn't hostile and is scanned. Uncertain means it's unscanned and not hostile. `rule` is one plain sentence stating that rule and `pace`.
- Produces: `build_holotable(tasks: list[dict], projects: list[dict], bodies: dict[str, str | None], inbox_text: str | None, today: date, operator: str, cfg: dict | None = None) -> dict` = `{"operator", "generated", "contacts", "forecast", "flotsam", "config", "stale", "stale_reason"}`.
  - `bodies` is keyed by contact `id`. `None` means unreadable, so the contact is treated as unscanned and gets a `why` of `"body unreadable"`.
  - `flotsam` = `{"inbox_lines": int | None}` (non-blank lines). `stale` is always False here (the I/O layer sets it).
  - Contacts are sorted: hostile, move, blip, body, unplotted. Within a layer, by date (None last), then id.

- [ ] **Step 1: Write failing tests:**
  - `test_forecast_counts_on_track_and_uncertain`: 3 in-ring targets (one hostile, one scanned and fine, one unscanned) give `in_range 3, on_track 1, uncertain 1`.
  - `test_unreadable_body_is_blip_not_crash`: `bodies[id] = None` for an in-ring task gives a blip whose `why` contains `"body unreadable"`.
  - `test_payload_shape_and_order`: exact top-level keys. Hostile sorts before move.
  - `test_inbox_line_count_ignores_blank_lines`: `"a\n\nb\n"` gives 2, and `None` stays `None`.
  - `test_operator_is_echoed`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement both files.**
- [ ] **Step 4: Run** `python3 -m pytest tests -q`. Expected: all pass, including the 95 existing tests.
- [ ] **Step 5: Commit** `feat(holotable): forecast and payload assembly`.

### Task 7: HTTP endpoints in the cockpit

**Files:**
- Modify: `cockpit.py` (beside `_state_map_payload` and the `do_GET` routes)
- Test: `tests/test_holotable_route.py` (follow `tests/test_map_route.py`'s pattern for exercising handler routes)

**Interfaces:**
- Consumes: `build_holotable` (Task 6), and `load_notes`/`build_link_index` (Task 4).
- Produces: `GET /api/holotable` returns the Task 6 payload. Cached 30 s. Marlin unreachable gives `stale: true` and a `stale_reason` naming which fetch failed.
- Produces: `GET /api/holotable/intel/<vault-rel-path-without-.md>` returns `{"id", "title", "brief": {"layer", "move", "unknowns", "links": [first 3 out]}, "out": [...], "in": [...]}`. Returns 403 outside the vault and 404 for a missing note. The link index is cached 30 s.
- Function names: `_holotable_payload() -> dict`, `_holotable_intel(note_id: str) -> tuple[int, dict]`.

- [ ] **Step 1: Write failing tests** with a `tmp_path` vault (via `VAULT_PATH`/monkeypatching `cockpit.VAULT`) and `_fetch_json` monkeypatched to return invented rows:
  - `test_holotable_endpoint_returns_payload`: 200 and the expected keys.
  - `test_holotable_marks_stale_when_marlin_unreachable`: `_fetch_json` returns `None`, giving `stale is True` and `"tasks"` in `stale_reason`.
  - `test_intel_returns_neighbors`: `Tasks/a` links `[[b]]`, giving `out == ["Projects/b"]`.
  - `test_intel_rejects_traversal`: `../etc/passwd` gives 403. `/etc/passwd` gives 403.
  - `test_intel_missing_note_is_404`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Bodies come from `VAULT / row["external_id"]`, with `OSError` giving `None`. Inbox comes from `VAULT / "Inbox.md"`. Intel path safety mirrors the existing `api/vault/read/` guard (`resolve()` + `is_relative_to(VAULT)`). The operator is `OPERATOR_NAME`, which already exists.
- [ ] **Step 4: Run** `python3 -m pytest tests -q`. Expected: all pass.
- [ ] **Step 5: Smoke test on dev.** Restart the dev cockpit (`:9110`) and run `curl -s localhost:9110/api/holotable | python3 -m json.tool | head -40`. Expected: real contacts, a forecast and `stale: false`. **Show the operator the forecast line and the hostiles.** This is the first time the system is seen working.
- [ ] **Step 6: Commit** `feat(holotable): /api/holotable and intel endpoints`. Also add a CHANGELOG entry.
