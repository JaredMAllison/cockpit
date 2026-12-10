# Holotable scan: break a task into steps, with the operator, on screen

Status: draft, awaiting operator approval. Plan 3 of the holotable
(marlin-adr-080; design `2026-11-28-holotable-design.md`, "Scanning").

## Why

From the holotable design: scanning is *"break it down into small steps,"
done with the operator by the scanner, so the operator never has to hold the
steps in their head.* An unscanned task is a blip: named, shape unknown. Today
nothing turns a blip into a route except writing the checklist by hand, which
is the step the operator can't reliably do.

## Goals

1. **A scan skill** (`/marlin-scan <task>`), run by Claude in Spellbook: a
   dialogue that writes the route into the task file in the existing route
   format (`System/Vault/schemas.md`, "Routes").
2. **Writes as it goes** (operator, 2026-11-29: *"I meant as you go."*). Each
   step, hold, unknown or anchor is written the moment it is agreed.
3. **Split view** (operator chose it): pressing Scan puts Spellbook and the
   Reader side by side in the hero space; the Reader shows the task file and
   re-reads it while the scan is open, so the route visibly fills in.
4. **An abandoned scan is visible as unfinished**, never mistaken for a
   finished route.

## Non-goals and anti-goals

- No Ariel scanner yet (later plan). The contract is the task file, so a
  later scanner needs no holotable change.
- The holotable stays read-only. It never writes the task file; only the
  skill in Spellbook does (design: "Writes go only through Spellbook or the
  scan").
- Anti-goal: a scan that interrogates. One question at a time; a question
  only when the answer changes the route. What can't be answered now goes to
  Unknowns instead of blocking.
- Anti-goal: guessed steps presented as agreed. Every written step is one the
  operator said yes to.
- Anti-goal: the scan rewriting the operator's existing work. Checked steps
  and existing text are never deleted or reworded.

## Approaches

- **Chosen: skill plus split view.** Readable at full size while talking,
  which is what the design pictured. Costs the most holotable layout work.
- Rejected: skill only, with a copy button. The route appears only in the
  terminal; the map is not part of the scan.
- Rejected: skill plus the existing windows (Reader in a tile). No new
  layout, but the tile is too small to read the route as it forms.
- Rejected earlier: the holotable writing the route through the backend.
  Breaks the read-only screen rule.

## Design

### The skill (`System/Skills/marlin-scan/SKILL.md`, vault)

Input: one task file path (`Tasks/<slug>.md`).

1. **Open.** Read the task: frontmatter, body, existing checklist, linked
   notes. Get today's date with `date`. Write the scan mark (below) as the
   first line of the body. Say in one or two lines what the task is, its
   deadline, and what the route already holds.
2. **Dialogue.** One question per turn. The scanner proposes the next step
   in concrete words and the operator says yes, edits, or no. On yes, the
   step is written at once (Edit tool), in route format:
   - a move: `- [ ] <step>`
   - a hold: `- [ ] ⏳ <who/what> (since YYYY-MM-DD) (chase Nd)`
   - an anchor (a step with a date worked back from the deadline): a normal
     step ending `(by YYYY-MM-DD)`. The scanner does the date math and says
     it ("appointment 12/10, so book by 12/03").
   - an unknown: a bullet under `## Unknowns` (created if missing).
   - pinned intel: a `[[wikilink]]` bullet under `## Intel`, only for notes
     the operator agrees are relevant. Links are what the intel panel
     already reads (`holotable/links.py`).
3. **Existing routes.** A task that already has a checklist is extended:
   new steps go where the operator says; checked steps stay; existing
   wording is not changed unless the operator asks.
4. **Close.** When the operator says done, or nothing is left to ask: play
   the whole route back in a few lines, then remove the scan mark. The
   route is then live on the map.

The skill writes only the body of that one task file. It never edits
frontmatter, never touches another note, and never deletes text it did not
write in this scan.

### The scan mark

A body line at column 0: `Scan open: YYYY-MM-DD`.

- Written at scan start, removed at close. If the operator walks away, it
  stays.
- The cockpit's route reader (`holotable/routes.py`) detects it. A task
  carrying it is treated as **unscanned** for the forecast (uncertain, never
  on track), and its intel carries a measured why:
  `scan open since YYYY-MM-DD`. Its steps still show in the Reader.
- Documented in `schemas.md` next to the route format.
- Why a body line and not frontmatter: Marlin's task API passes only a fixed
  set of frontmatter fields, so a frontmatter mark would never reach the
  holotable. The cockpit reads bodies directly.

### The `(by YYYY-MM-DD)` anchor

Documented in `schemas.md` as part of the route format. In this plan it is
text only: the forecast does not read it yet (seeded for the measured-pace
work, design v2).

**Update 2026-12-10: the forecast reads it.** A step with an anchor is
*scheduled*: it leaves the pace count, and turns hostile only when its date
passes while it is unchecked (`dated_step_overdue_days`). Undated steps are
paced as before. An unparseable anchor is named (`invalid_by`) and the step
is paced. Dated steps are not checked against each other; measured pace (v2)
is where an overload of dated steps would show.

### Holotable: the Scan button and split view

- **Scan button** in a task's intel panel (tasks only, not projects or other
  notes). Pressing it:
  1. copies `/marlin-scan Tasks/<slug>.md` to the clipboard;
  2. enters scan view for that task.
- **Copied text is checked first.** The contact id (which has no `.md`)
  must match `^Tasks/[A-Za-z0-9_-]+$`, or there is no Scan button. Spellbook is a
  bash shell that may or may not have Claude running in it, so the copied
  text must be harmless if pasted straight into bash.
- **Clipboard fallback.** The clipboard API only works on a secure origin
  (localhost counts; prod over a LAN IP does not). When copying fails, the
  command shows in a selectable text line at the top of the split.
- **Scan view.** Spellbook takes the left half of the hero space, the Reader
  the right half, showing the task. The two maps sit in the tile column.
  The Reader re-reads the note every 2 s while scan view is open, keeping
  its scroll position. A top line says `SCANNING <title> · paste into
  Claude in Spellbook` and has an `✕ end scan view` button.
- **Only the operator enters or leaves scan view** (same rule as the hero,
  marlin-adr-005 and marlin-adr-080). Ending scan view does not touch the
  file; the scan mark is the skill's to clear. Leaving restores the window
  arrangement from before the scan.
- **Spellbook is never reloaded** by entering or leaving scan view (windows
  are positioned, never remounted, as in v1).
- Window state lives in `holotable-ui/windows.js` as reducer actions
  (`startScan`, `endScan`), node-tested like the rest.

## Security

- Task text is untrusted vault input: the Reader renders it as text only,
  as in v1.
- The copied command is built only from a validated id (above).
- The skill's writes are confined to one named task file's body.

## Left to the builder

Exact split proportions and styling (match the v1 palette), the scan
header's wording beyond the line above, how the Reader keeps scroll position
across re-reads, and the skill's prose. (My calls, recorded here: the skill
lives in the vault's `System/Skills/`, which is where Claude skills live;
`## Intel` as the heading for pinned links; the 2 s re-read.)
