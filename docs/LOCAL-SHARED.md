# Local and Shared — the rules for every app

**Draft (not yet approved by Grant).** Written by Hrongar (Coder, Team A) for Frag T7 (improvement 8, R8). It describes what `packages/scope/` does now and the rules every app (Frag, Collide, Shatter) follows once it uses that library. Decisions it rests on are from `products/frag/START.md` (D15–D22, R6, R7); anything marked (A) is an assumption of the run, listed in `products/frag/ISSUES.md`.

## 1. Two scopes

Every item carries `scope: "local" | "shared"`.

| Scope | Where it lives | Who sees it |
| --- | --- | --- |
| **Local** | This PC only, in its save location | This PC |
| **Shared** | The app's tailnet host, in the host's save location | Every PC of the app (the host and its Connected PCs) |

Each app shows the scope on every item (Frag: the `Local` / `Shared` badge on each session tab).

## 2. Paths

| What | Path |
| --- | --- |
| Local items | `<save location>/<App>/Local/…` (Frag Run 1: `<user data>/Local/threads/<id>/thread.json`, captures in `<user data>/Local/captures/`) |
| Shared items on the host | `<host save location>/<App>/Shared/<id>/thread.json` (Frag Run 1: `<user data>/Frag/Shared/…`) |
| A Connected PC's read cache and outbox | `<save location>/<App>/Local/sync/cache/<id>.json`, `…/outbox/<id>.json` |
| The host's access password | `<user data>/access.json`: a salted scrypt hash only, never the password |
| A Connected PC's copy of the password | `<user data>/access-key.bin`, encrypted by the OS (Electron safeStorage); never stored when the OS cannot encrypt |

(A) In Run 1 the save location is the user-data folder (`%APPDATA%/<App>/`); a Settings field for it comes with D21's file-location work. Ids are one folder name: 1–64 of `A-Z a-z 0-9 _ -`, never a Windows device name.

- **Ids are unique across PCs.** An item gets its Shared id at its first Share: `shared-<time in base 36><6 random characters>`. On this PC the item keeps its own id (Frag: `session-n`) and remembers its Shared id (`sharedId`); on the host and on the other PCs it is known by the Shared id only. Message ids carry a random part too.
- A Connected PC keeps one read cache and outbox per host, port and mode (`Local/sync/<mode>-<host>-<port>/`), so a change of host starts clean.
- Every file is written whole or not at all (a temp file, then a rename); listings skip `*.tmp`.

## 3. Defaults (D16)

| Item | Default scope |
| --- | --- |
| Threads (sessions) | Local |
| Captures (shots, opened files and pages) | Local |
| Character packs | Shared, so an edit reaches every PC |
| Settings | Always Local, never Shared |

## 4. Share and Make local (D17, D18)

- **Share** asks once per thread "Include shots?": **Text only** (the default, first) or **Include shots**. Captures may show customer data, so Text only sends the text without any picture or shot reference.
- A Text only thread keeps this PC's own shots on this PC (`localShots`, `localImagePath`); those never go to the host.
- No picture data (`image`, `dataUrl`) ever goes to the host. A thread shared with its shots sends each shot's and message's **file name only** (`a.png`, never a folder of this PC). (Open question for Grant: what Include shots should mean now that pictures never travel.)
- **Make local** turns the thread back to Local and takes it out of the queue. What the host already has stays there (messages are never removed).

## 5. The host and Connected PCs (D15, D-A8)

- One PC per app is the **host** (Settings → This computer → host). It runs the host server on the app's port from Settings (Frag: 3700, D15) and keeps the Shared folder.
- The others are **Connected PCs**: they reach the host at `http://<host address>:<port>` with the access password (header `x-<app>-key`).
- The host binds its tailnet address only; without a known tailnet address it binds 127.0.0.1 (this PC only) (A). Never `0.0.0.0` or `::`.
- With no access password set, the host server does not start, and the app says so. A password is 8–256 printable ASCII characters. The host keeps its scrypt hash with the cost recorded (`scrypt$N=…,r=…,p=…$salt$hash`); a Connected PC refuses to keep its copy when the OS cannot really encrypt it (no keyring: Electron's `basic_text`).
- The host answers only requests whose Host header is its own address and port (127.0.0.1, localhost, [::1] or the bound address), else 421; then every request without the right password is refused (401). After 5 wrong passwords from one address each further try waits 1 s.
- A request body over the cap (6 MB) is refused while it arrives (413) and the connection is closed.

## 6. The offline queue and read cache (D22, R7)

- Every change to a Shared item goes first into the PC's **queue** (`share()`), then into the **outbox** on disk, then to the host. A restart keeps the outbox.
- Each change is stamped with its **owner PC** (when it has none) and the **time of the change**.
- When the host cannot be reached, the PC shows **"waiting for host"**, keeps its queue, and sends it when the host is back. A wrong password shows that the host refused the password (not "waiting").
- A change the host can never accept (400, 413) is dropped from the outbox; any other failure keeps it.
- Each PC keeps a **read cache** of the host's Shared items, so they open offline; its own queued edits show in it at once.
- A round runs at once and then every 500 ms (Frag `DEFAULT_POLL_MS`, at most 2 s), so a change reaches another PC within 5 s. After failures in a row the next round waits longer (up to 30 s; at least 10 s after a refused password); a good round resets it. Queued changes still move into the outbox meanwhile. The host also offers Server-Sent Events (`/events`, `thread-changed`) for later use.
- A Shared item closed on a PC never comes back to that PC as a new tab (Frag: `Local/sync/dismissed.json`).

## 7. Two PCs change the same item (R6)

- Messages are **append-only**: the host keeps the union of messages by id, ordered by time; nothing is ever removed, and an old queued change never removes newer messages.
- A message both sides hold, the title and the current item come from the copy with the later change time (a tie goes to the incoming one).
- The item's change time is the later of the two.

## 8. Owner PC and last change (improvement 9)

- Every Shared item keeps its **owner PC**: the PC that first shared it. A later change from another PC never changes the owner.
- Each Shared item shows its owner PC and its last change, e.g. `Shared · PC-A · 12 Dec 2026, 15:04`, followed by "waiting for host" while the host is away.

## 9. For each app

- Use `packages/scope/`: `share`, `makeLocal`, `discard`, the queue (`index.ts`, no Node, safe for a renderer); `hostServer`, `store`, `client`, `sync`, `merge` (Node only, every Node module passed in).
- Show Local / Shared on every item, the owner PC and last change on Shared ones, and "waiting for host" while the host is away.
- Settings never leave the PC.

## Open points for Grant

- The save location field (D21) and the tailnet address the host binds (Run 1: 127.0.0.1).
- What Include shots should mean now that pictures never travel (only file names do).
- Whether Make local should also remove the item from the host.
