# Photo board: sort the photos on a plugged-in drive

Status: approved by the operator 2026-12-11 ("Yes", to the design below).

## Why

Three external drives were found on 2026-12-11. The operator wants every photo
on each one, found by extension, on a page reached through the Marlin VPN: each
entry shows its absolute path and the image, has clickable choices, and a notes
field. The photos stay on their drive; it is viewed only while plugged in.

## Decisions (operator, 2026-12-11)

- Choices: **Keep, Delete, Move to Marlin, Tori's**, plus a note per photo.
- Behind the cockpit's login, on the WireGuard wall. (A password page on the
  house network was raised; the cockpit front already gives a password over TLS,
  reachable only on the tunnel, with no new port.)
- The operator views the photos himself, Tori's folder included ("I can look at
  the photos"). Nothing of Tori's is **moved** before she approves.

## Design

- **`photo_board/board.py`, on the host.** The cockpit container sees only the
  vault, and mounting removable drives into it risks the cockpit failing to start
  with no drive present. So the board is a throwaway host service, by the board
  rules of marlin-adr-084: started for a sorting session, stopped after. Stdlib
  only. It scans one mount point for photo extensions (skipping game, app and
  system folders, whose images are assets), serves image bytes, and saves drafts
  (`{id: {action, note}}`) in `~/.local/state/marlin/photo-board/<serial>.json`,
  outside the vault. Pressing a lit button again clears it.
- **It never moves, renames or deletes.** Choices are applied in chat, after the
  operator approves the batch (marlin-adr-084 rule 3). Marlin's photos go to
  `~/Documents/vault/images/` (marlin-adr-010); Tori's to a holding folder on her
  drive.
- **Path safety.** An id is a path relative to the mount. It must resolve to
  exactly that literal path (no `..`, no symlink), inside the mount, to a regular
  file with a photo extension.
- **Cockpit:** `/photos.html` (plain JS, no markup from data) and three
  pass-through routes, `GET /api/photos`, `GET /api/photos/file?id=`,
  `POST /api/photos/draft`, to `PHOTO_BOARD_URL`. Unset or unreachable gives a
  503 the page explains. The POST keeps the cockpit's JSON-only, same-origin rule.
- **Binding.** The board binds the deck's WireGuard address. Client peers reach
  only the cockpit's ports through the firewall, so they see the board only
  through the cockpit login. Host peers (Gretchen) reach every port, as they
  already do (marlin-adr-083).

## Running it

```bash
systemd-run --user --unit marlin-photo-board python3 -I ~/git/cockpit/photo_board/board.py \
  --root /run/media/deck/<label> --bind 10.77.0.1 --port 7850
systemctl --user stop marlin-photo-board   # when done
```

The cockpit needs `PHOTO_BOARD_URL=http://10.77.0.1:7850` in its environment
(floor_setup `[service.env]`).

## Known limits

- The cockpit serves one request at a time, so a page of images loads one by one.
- HEIC, RAW and TIFF are listed without a preview (browsers can't draw them).
