# Holotable Cutover Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Production cockpits (`:9100` jared, `:9200` second operator) serve the holotable at `/`, the panel screen is deleted, and rollback is one retag.

**Architecture:** Three code tasks on `feat/holotable-screen` (Spellbook host, ADL strip, front page and deletions), one docs task, then two operational tasks that leave the worktree: merge to public `main`, and rebuild both production images. Pure helpers stay in dual-export modules under `holotable-ui/` and are node-tested; routing is tested through a real `CockpitHandler`.

**Tech Stack:** Python `http.server`, React 18 UMD + in-browser Babel, node `--test`, pytest, docker compose on the host.

**Spec:** `docs/superpowers/specs/2026-11-29-holotable-cutover-design.md`

## Final review amendments

- Task 1 reversed: ttyd listens on loopback only (unauthenticated shell), so `spellbookUrl(port)` returns `http://localhost:<port>`. The code blocks below show the first draft.
- Static route: dot segments are 404 (`.git` and ledgers were servable).
- Task 6: build from `git archive $SHA` piped to `docker build -`, never the directory; restart both nginx fronts after `up` and after rollback; verify `/.git/config` is 404.

## Global Constraints

- Tests: `node --test tests-js/` and `python3 -m pytest -q`, both green at every commit.
- Vault and note text render as text only; no `innerHTML` / `dangerouslySetInnerHTML` (existing page test).
- ADL done goes only through Marlin's `/done` endpoint (`markAdlDone` in `hooks/api.js`), never `/api/vault/write`.
- Production images are built from a committed, clean ref with `org.opencontainers.image.revision=<sha>` (marlin-adr-055).
- Public repo: scrub files, `git log -p main..HEAD`, and author/committer lines before push. Never push `backup/holotable-prescrub-2026-11-29`.
- **Stop and confirm with the operator** before `git push` (Task 5) and before the production rebuild (Task 6).
- Commit trailer lines per session attribution.

## Review Focus

1. Opening the cockpit from another LAN device (e.g. `http://192.0.2.8:9100`): Spellbook should load from `192.0.2.8`, not the viewer's own `localhost`. Pinned in Task 1.
2. Marlin down, or `/api/adls` returning an error object instead of a list: the strip should vanish, not crash the top bar. Pinned in Task 2.
3. An ADL title containing `&`, `?`, `#`, or non-ASCII: marking it done must send that exact title. `markAdlDone` already uses `encodeURIComponent`; Task 2's helper must pass titles through unchanged. Pinned in Task 2.
4. `/` requested with a query string (`/?t=1`, bookmarks, cache-busters): still the holotable. Pinned in Task 3.
5. A deleted file still referenced by `holotable.html` (a dead `<script src>`): the page would half-load. Pinned in Task 3 by checking every local script the page names exists on disk.

---

### Task 1: Spellbook loads from the serving host

**Files:**
- Modify: `holotable-ui/windows.js` (add and export `spellbookUrl`)
- Modify: `holotable-ui/Holotable.jsx:437` (iframe `src`)
- Test: `tests-js/windows.test.js`

**Interfaces:**
- Produces: `spellbookUrl(hostname: string, port: number) -> string | null`

- [ ] **Step 1: Write the failing tests**

```js
test('spellbookUrl points at the host that served the page', () => {
  assert.equal(spellbookUrl('192.0.2.8', 7682), 'http://192.0.2.8:7682');
  assert.equal(spellbookUrl('localhost', 7683), 'http://localhost:7683');
});
test('spellbookUrl refuses a missing host or a non-port', () => {
  assert.equal(spellbookUrl('', 7682), null);
  assert.equal(spellbookUrl('192.0.2.8', null), null);
  assert.equal(spellbookUrl('192.0.2.8', 0), null);
  assert.equal(spellbookUrl('192.0.2.8', 70000), null);
  assert.equal(spellbookUrl('192.0.2.8', '7682/x'), null);
});
```

- [ ] **Step 2: Run** `node --test tests-js/windows.test.js` — Expected: FAIL, `spellbookUrl is not a function`.
- [ ] **Step 3: Implement** `spellbookUrl` (integer port 1–65535, non-empty host string) and use `H.spellbookUrl(location.hostname, ttydPort)` in the iframe; a null result shows the existing "Resolving operator…" placeholder.
- [ ] **Step 4: Run** `node --test tests-js/` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(holotable): Spellbook loads from the host that served the page`.

### Task 2: ADL strip in the top bar (Quickhacks comes along)

**Files:**
- Create: `holotable-ui/adls.js`
- Modify: `holotable-ui/Holotable.jsx` (`TopBar` gains `adls`, `onAdlDone`; `Holotable` polls `fetchAdls` every 30000 ms)
- Modify: `holotable.html` (load `holotable-ui/adls.js` after `filters.js`, before `Holotable.jsx`)
- Test: `tests-js/adls.test.js`, `tests/test_holotable_page.py` (add `adls.js` to the served-scripts parametrize and the never-innerHTML parametrize)

**Interfaces:**
- Produces: `adlTitles(data: any) -> string[]` and `withoutAdl(titles: string[], title: string) -> string[]`, on `window.Holo` / `module.exports`.

- [ ] **Step 1: Write the failing tests**

```js
test('adlTitles keeps titles in order, exactly as given', () => {
  assert.deepEqual(adlTitles([{ title: 'Water plants' }, { title: 'Fish & chips? #2' }, { title: 'Café' }]),
    ['Water plants', 'Fish & chips? #2', 'Café']);
});
test('adlTitles is empty for anything that is not a list of titled items', () => {
  assert.deepEqual(adlTitles(null), []);
  assert.deepEqual(adlTitles({ error: 'down' }), []);
  assert.deepEqual(adlTitles([{ title: '' }, { title: 3 }, {}, null]), []);
});
test('adlTitles drops repeats', () => {
  assert.deepEqual(adlTitles([{ title: 'Water plants' }, { title: 'Water plants' }]), ['Water plants']);
});
test('withoutAdl removes only the one marked done', () => {
  assert.deepEqual(withoutAdl(['Water plants', 'Fish'], 'Water plants'), ['Fish']);
  assert.deepEqual(withoutAdl(['Water plants'], 'Other'), ['Water plants']);
});
```

Page test: `adls.js` served as javascript; page loads it before `Holotable.jsx`.

- [ ] **Step 2: Run** `node --test tests-js/adls.test.js` and `python3 -m pytest -q tests/test_holotable_page.py` — Expected: FAIL (module missing; 404).
- [ ] **Step 3: Implement** `adls.js`; in `Holotable`, keep a `done` set cleared whenever fresh poll data arrives; shown list is `adlTitles(data)` minus `done`. Clicking an ADL calls `markAdlDone(title)` and adds it to `done`. `TopBar` renders nothing for an empty list, otherwise `ADL` followed by one button per title (text only, v1 palette).
- [ ] **Step 4: Run** both suites — Expected: PASS.
- [ ] **Step 5: Commit** `feat(holotable): ADL strip in the top bar (Quickhacks comes along)`.

### Task 3: `/` serves the holotable; the panel screen is deleted

**Files:**
- Modify: `cockpit.py` (`do_GET`: empty path → `holotable.html`; the `COCKPIT_ENV` injection applies to `holotable.html`)
- Modify: `holotable-ui/Holotable.jsx` (`TopBar` shows `DEV` when `window.COCKPIT_ENV === 'dev'`, marlin-adr-055 §4)
- Delete: `index.html`, `app.jsx`, `zelda-frame.jsx`, `subscreen-transition.jsx`, `theme-context.jsx`, `editable.jsx`, `descriptive.js`, `oot.js`, `buttons/`, `panels/`
- Test: `tests/test_holotable_page.py`

- [ ] **Step 1: Write the failing tests**

```python
@pytest.mark.parametrize("path", ["/", "/?t=1"])
def test_front_page_is_the_holotable(base, path):
    status, _, body = _get(f"{base}{path}")
    assert status == 200
    assert "holotable-ui/Holotable.jsx" in body
    assert 'window.COCKPIT_ENV="' in body

def test_old_panel_screen_is_gone(base):
    with pytest.raises(urllib.error.HTTPError) as e:
        _get(f"{base}/app.jsx")
    assert e.value.code == 404

def test_every_local_script_the_page_names_exists():
    html = (cockpit.STATIC / "holotable.html").read_text()
    for src in re.findall(r'src="([^"]+)"', html):
        if not src.startswith("http"):
            assert (cockpit.STATIC / src).is_file(), src
```

- [ ] **Step 2: Run** `python3 -m pytest -q tests/test_holotable_page.py` — Expected: FAIL (front page is the panel screen; `app.jsx` is 200).
- [ ] **Step 3: Before deleting,** run `grep -rn` for each deleted file's basename across the tree (excluding `.git`, `node_modules`, `docs/`) and confirm the only referrers are other deleted files. A hit elsewhere is a ruling, not a deletion.
- [ ] **Step 4: Implement** the route change, the DEV marker, and `git rm` the list.
- [ ] **Step 5: Run** `node --test tests-js/` and `python3 -m pytest -q` — Expected: PASS.
- [ ] **Step 6: Live check** on the dev server (`127.0.0.1:9111`, restart it first): `/` shows the holotable with `DEV`, Spellbook loads, ADL strip hidden or listing today's ADLs.
- [ ] **Step 7: Commit** `feat(cockpit): the holotable is the front page; panel screen removed (marlin-adr-080)`.

### Task 4: Docs

**Files:**
- Modify: `CHANGELOG.md` (cutover entry: `/` is the holotable, ADL strip, Spellbook host, dropped panels and inbox field), `README.md` (what `/` serves; panel docs removed)
- Vault (`vault/2026-11-28-session` branch): `Decisions/marlin-adr-080-holotable-one-screen-cockpit.md` — compliance line names the ADL-done exception through Marlin's `/done`; dated cutover note.

- [ ] **Step 1:** Edit both cockpit docs; grep README for `panel`, `sub-screen`, `index.html` and fix each stale line.
- [ ] **Step 2:** Edit ADR-080.
- [ ] **Step 3: Commit** each repo separately.

### Task 5: Merge to `main` (public)

- [ ] **Step 1: Scrub.** `git log main..HEAD --format='%an <%ae> | %cn <%ce>' | sort -u` — Expected: noreply only. `git diff main..HEAD` and `git log -p main..HEAD` grepped for household names, host names, IPs other than documented defaults (`127.0.0.1`, `localhost`), health, housing, disability terms. Any hit: stop and report.
- [ ] **Step 2: STOP — confirm with the operator,** then `git push -u origin feat/holotable-screen` and `gh pr create` against `main`.
- [ ] **Step 3:** `gh pr merge --squash` (the operator's cutover request covers the merge; confirm in the same message as the push). Then `git -C ~/git/cockpit pull` on `main`.
- [ ] **Step 4:** Restart dev: `systemctl --user restart cockpit.service` (`~/git/cockpit-dev` already points at `~/git/cockpit`). Expected: `:9110/` serves the holotable.

### Task 6: Deploy both production cockpits

- [ ] **Step 1: STOP — confirm with the operator.**
- [ ] **Step 2: Gate.** `git -C ~/git/cockpit status --porcelain` — Expected: empty. `SHA=$(git -C ~/git/cockpit rev-parse HEAD)`.
- [ ] **Step 3: Rollback tags.** `docker tag git-cockpit:latest git-cockpit:pre-holotable` and `docker tag git-cockpit-robin:latest git-cockpit-robin:pre-holotable`.
- [ ] **Step 4: Build.** `docker build --label org.opencontainers.image.revision=$SHA -t git-cockpit:latest -t git-cockpit-robin:latest ~/git/cockpit`, then `docker compose -f ~/git/docker-compose.yml up -d --no-build cockpit cockpit-robin`.
- [ ] **Step 5: Verify** inside each container network via the auth front: `curl -s -u` is not available to the assistant, so check the containers directly: `docker exec git-cockpit-1 python -c` fetching `http://localhost:8080/`, `/api/holotable`, `/api/operator` (Expected: holotable page; contacts list; `jared`/7682). Same for `git-cockpit-robin-1` (Expected: `robin`/7683). `docker inspect` shows the revision label equal to `$SHA`.
- [ ] **Step 6:** Operator opens `:9100`: one screen, Spellbook as a window.
- [ ] **Step 7: Docs.** the vault host port map (9100/9200 serve the holotable; rollback commands), vault task `design-project-visualizer.md` (cutover recorded), commit on the vault branch.
