# Shatter Run 2 — task list

2026-12-12, updated 2026-12-14 · Planner (Irileth). **Draft (not yet approved by Grant).** Grant's feedback goes in **S9**. Until Grant approves this list, `docs/run-queue.md` item 5 stays not ready.

## Goal (Grant 2026-12-14)

Shatter is Grant's viewer for ports and for every current Project Iron build: he runs Frag, Hoard and Distill (then Jolt, Burst and the Netting desktop app) inside Shatter, demos them and gives feedback from there. Run 2 is built around that goal first; S12–S16 serve it.

## How each build shows in Shatter

| App | What it is | In Shatter today (0.1.0) | After Run 2 (Draft) | Blocker |
| --- | --- | --- | --- | --- |
| **Frag** | Electron app + Shatter sidebar (T8b) | Not there: 0.1.0 was built before T8b | Right sidebar in the 0.2.0 build (S10); also the standalone web build as a demo tab (S12) | None for the sidebar. Web build demo: works only if Frag's browser build runs without Electron, as its browser e2e does (A) |
| **Hoard** | Phone PWA with its own fake Netting server | A web shortcut to `http://localhost:4318/hoard/` works today if Grant runs `pnpm build && pnpm fake` himself (T7 web view takes any http URL) | Demo tab started by the launcher (S12), shown in a phone frame (S14) | None |
| **Distill** | Electron app; web build for Hoard is Distill T13 | Not possible: the web entry is a stub (`platform/web.ts` throws "not available on web") | Demo tab (S12), and inside Hoard at `/hoard/distill/` (Hoard H13) | **Distill T13 (web build)**, a stretch item in Distill Run 1 that is still running. Until then, the Distill desktop exe runs outside Shatter |

Sources for every row: `START.md` (D10, D15, D17, D34, R14, "Run 2 adds"), `products/jolt/SPEC.md` (J10, J11), `products/hoard/SPEC.md` ("Changes logged for other teams"), Frag `ISSUES.md` rows 17 and 22, Shatter `ISSUES.md` row 16, and the AI rule (`docs/agentic-dev-plan.md`, 2026-12-12).

## Starting state

- Shatter Run 1 (PR #13) and Frag Run 1 with Shatter's Frag sidebar (T8b, PR #16) were merged into `development` on 2026-12-14.
- **Branch (A):** `shatter/run2` is cut from `origin/development` (updated 2026-12-14; it now holds both). Merge Grant's newest session branch into it. Task branches are `shatter/S<n>-<slug>`.
- Grant is running Shatter 0.1.0 on Windows. His findings come through S9.
- Netting core replaces the Shatter host (Grant 2026-12-14). The change list is SH1–SH8 in `docs/netting-app-changes.md`. See "Conflicts" below for where it goes.

## Board

| ID | Task | Acceptance check | Depends on | Must/Stretch |
| --- | --- | --- | --- | --- |
| S1 | Headscale server address as a Settings field `[headscale-url]`. Connect passes it to the Tailscale client (`--login-server`), so a PC that is not signed in yet can join (D17) | Fake CLI tests check that `--login-server` is passed; the value persists; an empty value keeps today's behaviour | — | Must |
| S2 | Collide as a tab type in the viewing area (D34), with the Collide version pinned (R14, Frag D23) | Open a `.collide`/snip/Markdown file as a Collide tab; save goes back through Collide's own code; Frag captures the Collide tab's viewing area | — | Must |
| S3 | Live/Mark (D10, improvement 3): freeze the live view (VNC or web) and mark it up with Collide callouts in the same tab | Freeze → callouts → Save/Copy work like Collide; Live returns to the stream; Frag can ask about the marked frame | S2 | Must |
| S4 | Mobile ports for Hoard. Open port gets a **Show on phones** toggle, and the `shatter` command an option for it. `PortConnection` gains `showOnPhones`. The port is registered with Netting through the Draft contract (Hoard `packages/netting-api`, against a fake), and Shatter opens the same Netting proxy URL Hoard uses | A port marked Show on phones appears on the fake Netting registry within 5 s; Shatter loads the proxy URL in its viewing area; turning the toggle off removes it | — | Must |
| S5 | Clipboard moves to Jolt (J10, J11). Clipboard and Copies read through `@netting/jolt-client` (`list`, `subscribe`, `pin`, Pull). Shatter stops capturing clips itself and drops its port-3600 clip store; the old store's clips are migrated or left read-only (A) | The sidebar shows the fake Agent's clips; Pin goes to the fake Netting core; no clip capture code runs in Shatter; masked clips never show | Jolt Run 1 T8 (client kit) | Must if Jolt Run 1 is done, else Stretch |
| S6 | AI rule (2026-12-12). Frag in Shatter shows AI actions only through Netting core or a direct Claude connection, and hides them otherwise; Shatter D31's wording is updated | With neither reachable (fake), Frag's AI actions are hidden in Shatter; with the fake Netting core, requests go only there | — | Must |
| S7 | Character picker in Shatter's Frag header (Frag ISSUES 22: "Collide/Shatter pickers Run 2") | Same picker and per-PC memory as Frag; there is one Frag mark in the header (Grant decides Frag ISSUES 22) | — | Stretch |
| S8 | UltraVNC on Windows (ISSUES 16): Settings field for the `ultravnc.ini` path; the helper starts UltraVNC with it | Fake helper test; Windows check in `TESTER-NOTES.md` | — | Stretch |
| S9 | **Grant's Shatter feedback** (from his feedback chat, 2026-12-12): [rows to be added] | [per row] | — | Must (Grant sets the order) |
| S12 | **Demo launcher** in a new folder `tools/iron-demo/` (owned by this run). `pnpm demo <app>` or `pnpm demo all` builds each app's web build **with its existing scripts and fakes** and serves each one on its own port (A): Hoard 4318 (`/hoard/`, its own `fake/server.mjs`), Frag 4401, Distill 4402 (once Distill T13 exists), Jolt 4403, Burst 4404, Netting desktop 4405. It binds `127.0.0.1` by default; `--mesh` binds this PC's tailnet address, so another PC opens it with Open port. `GET /status` lists each app's name, port, version and git branch | Fake-free smoke test: `pnpm demo hoard` answers on 4318 within 60 s; `all` skips an app without a web build and names it ("Distill: no web build yet (Distill T13)"); no file under another `products/` folder changes; nothing listens on `0.0.0.0` | — | Must |
| S13 | **Builds panel** in Shatter: a "Project Iron builds" section in the left panel lists the apps from the launcher's `/status`, each with a status dot, version/branch and **Open**. Open opens the app as a web tab in the session in front, using the T7 web view (View only / Control rules unchanged). With the launcher not running, the panel says how to start it | Fake `/status` with 3 apps: 3 rows; Open shows the page in the viewing area; a stopped app turns red within 5 s; the panel never starts a process itself (A) | S12 | Must |
| S14 | **Device frame** for a web tab: Phone, Tablet and Fit, chosen from the session bar. Sizes (A): Phone 412 × 915 (Pixel 9 Pro), Tablet 834 × 1194 (iPad Pro 11"), Fit = today's view. The tab remembers its frame per app | Hoard in Phone frame: the page reports `innerWidth` 412; switching to Fit fills the view; the frame survives leaving and coming back to the tab | S13 | Must |
| S15 | **Feedback note** on any tab (web, VNC, Collide): **Feedback** freezes the frame (S3), Grant marks it up and types a note, and it is saved to the session as `feedback/<app>/<date>-<n>.md` plus the PNG. **Copy feedback** copies all of one app's notes as Markdown (T7's Copy as Markdown layout), to paste into that app's planning chat | Two notes on Hoard and one on Frag: Copy feedback for Hoard holds exactly 2 notes with their image links; notes survive a restart; masked text is never written | S3 | Must |
| S16 | **Frag on demo tabs:** the Frag sidebar captures the demo tab in front and keeps one thread per app, keyed by page URL (Frag T9 document threads) | With Hoard and Frag tabs open, a shot of each lands in its own thread; with no AI reachable, AI actions stay hidden (S6) | S6, S13 | Must |
| S10 | Windows test build 0.2.0 (offline installer, `resedit`, no Wine; as T11) | Installer and portable exe with the icon and version checked; not uploaded | All attempted | Must |
| S11 | Handoff | `HANDOFF.md` matches the board; draft PR into `development` | All attempted | Must |

**Order (Draft, not yet approved by Grant):** S12, S13, S14 (Hoard and Frag can be demoed), then S6, S3, S15, S16 (feedback from inside Shatter), then the S9 rows, then S2, S1, S7, S8, then S10 and S11. S4 and S5 move to the Netting change run (see Conflicts).

## Conflicts with the existing tasks and decisions (for Grant)

1. **Netting migration (SH1–SH8, S1, S4, S5) vs. the demo goal.** SH1 retires the port-3600 host, which Shatter needs for sessions, clips and VNC today. If Run 2 does SH1 before Netting core runs on the Boxx, Shatter stops working as the demo viewer. Draft: Run 2 keeps the host and does the demo goal; SH1–SH8, S4 (→ SH5) and S5 (→ SH3) become a **Shatter Netting change run (Run 3)** once Netting core is installed on the Boxx. S1 (Headscale field) stays in Run 2, because the mesh is needed now; SH7 may replace it later.
2. **Open port allows only mesh nodes** (T9, ISSUES 18). A demo server on the same PC is opened through the T7 web view (any http URL, localhost included) and not through Open port, so Run 1's mesh-only rule stays. Opening another PC's demo needs `--mesh` and the VPN.
3. **"The run never edits other products' folders."** The launcher calls each app's existing scripts from `tools/iron-demo/` and changes nothing in those folders. If an app has no usable web build, that goes to the app's own next run as a request: Distill T13 (in Distill Run 1 now), and Frag's browser build only if it fails (A).
4. **Distill depends on Distill T13.** Distill and Distill-inside-Hoard can't be demoed in Shatter until T13 is built. Draft: ask Distill Run 1 to do T13 before T15.
5. **S7 (character picker)** may be replaced by Scramble-assigned agents (FR1, open question in `docs/netting-app-changes.md`). It stays Stretch.

**Rules:** the queue rules (`docs/run-queue.md`) and the Run 1 task loop (`RUN.md`). The run never edits `products/collide/`, `products/frag/`, `products/jolt/` or `products/hoard/`, except the pinned Collide and Frag adapter files already used in Run 1.

## Notes for Grant (Draft)

- **D15 (phone view-only page on 3600):** Hoard takes this over (Hoard `SPEC.md`). Draft: drop D15 from Shatter.
- **Apache Guacamole for RDP** (START.md) is left out; it stays a later option.
- **Netting naming:** Shatter's host on 3600 stays until Netting core exists (Hoard OPEN-3). The real Netting host replaces it in a later run.

## Grant's answers (2026-12-14, ElevenLabs voice Q&A call)

- **This list (S1–S11): on hold.** Item 5 in `docs/run-queue.md` stays not ready.
- **S5 (clipboard to Jolt):** run it in Run 2, not after Netting core. Jolt's clipboard is the only part of Jolt embedded in other apps; files are picked in the full Jolt app with "Open in Shatter" (Jolt T13, Grant 2026-12-14).
- **S8 (UltraVNC):** add the Settings field for the `ultravnc.ini` path; Grant still provides the file or its path.
- **D15:** dropped from Shatter; Hoard takes over phone access.
- **Effect of a Frag decision (Grant 2026-12-14):** default builds have no Frag characters and no picker (Frag T15), so **S7 (character picker in Shatter) is likely void**; confirm with Grant when the list comes off hold.

## Questions for Grant

1. Approve the demo goal rows S12–S16, their ports and the device sizes, or change them.
2. Move the Netting migration (SH1–SH8, S4, S5) to a Shatter Run 3 after Netting core is on the Boxx? (This also answers whether S5 belongs in Run 2.)
3. Should Distill Run 1 do T13 (web build) next, so Distill can be demoed in Shatter and in Hoard?
4. Drop D15 (the view-only phone page) now that Hoard replaces it?
5. Your S9 feedback on Shatter 0.1.0, one area at a time.
