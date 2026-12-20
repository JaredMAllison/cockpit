# Holotable cutover: the holotable becomes the production cockpit

Status: draft, awaiting operator approval. Plan 4 of the holotable
(marlin-adr-080; design `2026-11-28-holotable-design.md`, "Rollout runs side
by side ... Cutover is a separate, explicit step").

## Why

The holotable is built and proven on dev. Production (`:9100`) still serves
the panel cockpit, which the operator only opens to reach Spellbook. The
operator wants the shape in hand before more tinkering: *"cutover. The scan
can be tinkered with at any time. Getting a shape in hand first is
important."*

## Goals

1. Opening the production cockpit shows the holotable: one screen, Spellbook
   as a window (ADR-080 compliance: "Verify by opening the cockpit").
2. The panel-switching screen is gone from the code (operator chose option 1:
   *"1 works."*).
3. Rollback is one step: retag the previous images and restart.
4. Both production cockpits switch: `:9100` and the second operator's
   `:9200` (operator approved).

## Non-goals

- **Moving hosting to another machine.** The current host keeps hosting
  (operator: *"Yep"* to cutover here now, host move after). The move is its own
  project under marlin-adr-078.
- **Inbox capture field.** Dropped with the old screen. Operator: *"I would
  use it, but a active spellbook makes it a non-issue."* Capture goes
  through `/marlin-capture` in Spellbook.
- **Backend cleanup.** Backend endpoints (`/api/state-map`, `/api/map`,
  `/api/vault/*`, etc.) stay. Other clients may use them; removing them is a
  separate change with its own check.
- No new holotable features beyond what is listed here.

## Anti-goals

- A cutover with no way back.
- Personal content or the personal email reaching the public repo
  (`feedback_public_repo_history_scrub`).
- A production image built from a dirty tree or without its commit recorded
  (marlin-adr-055).

## Approaches (operator picked 1)

1. **Chosen: replace, keep the old images for rollback.** `/` serves the
   holotable; the panel screen and dropped panels are deleted; the running
   images are tagged `pre-holotable` before the rebuild.
2. Rejected: keep the old screen at `/panels` for a few weeks. Two screens to
   maintain; ADR-080 says one screen after cutover; the operator does not use
   the panels.
3. Rejected: switch the front page only, delete nothing. Ships dead code to a
   public repo and leaves a cleanup task.

## Design

### 1. Quickhacks comes along (ADR-080)

Quickhacks was the mode switcher plus the ADL list. The holotable top bar
already has the mode switcher. **The ADL list is added:** today's ADLs from
Marlin (`fetchAdls`, polled 30 s), each one clickable to mark done
(`markAdlDone`, Marlin's own `/done` endpoint), hidden when the list is empty.
It lives in the holotable top bar (Claude's call: always in view, no new
window).

⚠️ ADR-080's compliance line says no holotable code writes the vault except
plot-on-contact. Marking an ADL done writes a task file through Marlin.
ADR-080 also says Quickhacks comes along, and Quickhacks *is* ADL-done.
**Claude's call:** the ADR's explicit "Quickhacks comes along" wins; the
write goes through Marlin's existing endpoint, never the cockpit's
`/api/vault/write`. The compliance line is amended to name this exception.

### 2. Spellbook stays on loopback (amended after final review)

First drafted as `http://${location.hostname}:<ttyd_port>`. The final review
found ttyd listens on loopback only, deliberately: it is an unauthenticated
writable shell. Pointing the iframe at the page's host would break Spellbook
from any non-loopback address and invite rebinding ttyd to the LAN. So the
iframe stays `http://localhost:<ttyd_port>` (validated port), and the
holotable is a screen for the host's own browser. The top bar's Marlin calls
(`hooks/api.js`, `localhost:7832`) have the same limit. LAN access needs
ttyd and Marlin behind the authenticated front: seeded with the host move.

### 3. The front page

- `/` serves `holotable.html` (with the `COCKPIT_ENV` injection
  `index.html` gets today, so the DEV marker still shows on dev).
  `/holotable.html` keeps working.
- Deleted: `index.html`, `app.jsx`, `zelda-frame.jsx`,
  `subscreen-transition.jsx`, `theme-context.jsx`, `editable.jsx`,
  `descriptive.js`, `oot.js`, `buttons/`, and every `panels/` file. Before
  deleting, each file is checked to be referenced only by `index.html` or by
  another deleted file. Anything the holotable still uses (`hooks/`) stays.

### 4. Merge (public repo)

1. Scrub: grep the branch's files **and** `git log -p main..HEAD` for names,
   host names, IPs and ports beyond the documented defaults, health, housing
   and disability details; check `git log main..HEAD --format='%an <%ae> %cn <%ce>'`
   is noreply only.
2. Push `feat/holotable-screen`, open a PR, squash-merge (marlin-adr-052:
   code branch). **Operator confirms before the push.** Never push
   `backup/holotable-prescrub-2026-11-29`.

### 5. Deploy (production)

**Operator confirms before this step.** On the host:

1. `~/git/cockpit` on `main`, pulled to the merge commit, `git status
   --porcelain` empty (marlin-adr-055 gate).
2. `docker tag git-cockpit git-cockpit:pre-holotable` and the same for the
   second operator's image.
3. Build from the committed ref only, never the directory (the directory
   holds `.git`, worktrees and ledgers; amended after final review):
   `git archive $SHA | docker build --label org.opencontainers.image.revision=$SHA -t git-cockpit:latest -t git-cockpit-robin:latest -`.
   Then `docker compose -f ~/git/docker-compose.yml up -d --no-build cockpit cockpit-robin`
   and `restart cockpit-auth cockpit-auth-robin` (nginx resolves its upstream
   once at start; a recreated container can change IP and give a 502).
4. Verify on each port: `/` returns the holotable page, `/api/holotable`
   returns contacts, `/api/operator` names the right operator and ttyd port,
   `/.git/config` is 404. Then the operator opens `:9100` and sees one
   screen with Spellbook.

**Rollback:** retag `pre-holotable` to `latest` for both images, then
`docker compose -f ~/git/docker-compose.yml up -d --no-build cockpit cockpit-robin`
and restart both nginx fronts.

### 6. Docs

- ADR-080: compliance line amended (ADL exception); a dated cutover note.
- The vault's host port map: 9100/9200 now serve the holotable; rollback tag.
- Cockpit `CHANGELOG.md` and `README.md` (what `/` serves, the dropped
  panels).
- The vault task for the holotable: cutover recorded.

## Security

- ADL titles are vault text: rendered as text only, as in v1.
- Spellbook (ttyd) stays on loopback; it is never exposed to the LAN.
- The static route never serves a path with a dot segment (`.git`, ledgers).
- Production stays behind the existing nginx basic auth.

## Left to the builder

The ADL strip's styling (v1 palette), where in the top bar it sits, the
deploy command's exact form (a script in `deploy/` or documented commands).
