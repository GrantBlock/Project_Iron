# 5. Collide on the network

Draft (not yet approved by Grant). 2026-12-12. Collide as installed (`products/collide/INSTALL.md`).

## What it is for

Gets a snip or Markdown file made in Collide on one PC onto the other PC. Collide doesn't do this itself yet: **Shatter watches Collide's save folders** and sends each new item to the Shatter host (D28, Shatter T4). The item lands in the active session's Clipboard on every PC within 5 s.

## Works today / waits

| Part | Status |
| --- | --- |
| Collide saves locally (`Documents\Collide\Markups`) | **Works today** |
| Shatter picks up Collide snips (image + callouts) and Markdown and sends them to the host | **Works today** (guide 3 first) |
| Collide's own **Connected mode** | **Layout only.** Its light just checks whether the saved address answers (Collide ISSUES 41, 44, 51). Collide has no network server, and sends nothing |
| Collide as a tab inside Shatter | **Waits for Shatter Run 2 S2** |
| Collide's files in Jolt's Shared folders (Netting core) | **Waits for Jolt and Netting core** |

## Prerequisites

- Guide 3 done: `[pc-1]` is the Shatter host, and `[pc-2]` is connected.
- Collide installed on both PCs.

## Steps

1. On each PC, check where Collide saves. The default is `Documents\Collide\Markups`. If you changed it, note the folder.
2. In **Shatter → Settings → Collide folders**: the field starts filled with Collide's own folder when Collide's settings name one, else it's empty and the default applies (Shatter ISSUES 7). Add any other folder Collide saves to. Click its **Save folders** button.
3. Open the session you're working in as the tab in front. With no session tab in front, new items go to a session called **Unsorted**.
4. Leave Collide's **Enable Connected mode** off for now. It would only show a light; nothing travels through it.
5. `[pc-2]` stores nothing (Grant 2026-12-12), but Collide still saves on it first, in `Documents\Collide\Markups`. Delete old markups there by hand once they're on the host. Shatter has no "remove after send" option (A).

## Check

- On `[pc-2]`, snip in Collide (**Ctrl + Alt + S**), add a callout, **Save**. Within 5 s the snip shows in the Clipboard on `[pc-1]`. **Open** shows the picture with its callouts.
- Save a Markdown file in Collide on `[pc-1]`: it shows on `[pc-2]` within 5 s.
- A markup saved before Shatter started watching isn't sent: a folder's first look is its baseline. Save it again to send it.

## Undo

- Clear the extra folders in **Shatter → Settings → Collide folders** and save. With an empty list, Shatter still watches Collide's default folder. To stop it completely, turn the PC's Shatter mode off (guide 3, Undo).
- Clips already pinned stay on the host until you unpin or delete the session.
