# Shatter Run 2 — task list

2026-12-12, updated 2026-12-14 · Planner (Irileth). **Approved by Grant 2026-12-14 ("approved on all").** This replaces the 2026-12-14 voice Q&A "on hold". `docs/run-queue.md` item 5 is ready. S9 stays open: Grant's feedback rows are added as he gives them, and each new row needs his approval before the run builds it.

## Goal (Grant 2026-12-14)

**Highest priority of Run 2 (Grant 2026-12-14):** a basic Shatter in which every current Project Iron app runs and can be demoed (S12, S13, S14, S16, then the S10 build), to keep Grant's schedule. Everything else comes after it.

Shatter is Grant's viewer for ports and for every current Project Iron build: he runs Frag, Hoard and Distill (then Jolt, Burst and the Netting desktop app) inside Shatter, demos them and gives feedback from there. Run 2 is built around that goal first; S12–S16 serve it.

## How each build shows in Shatter

| App | What it is | In Shatter today (0.1.0) | After Run 2 | Blocker |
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
| S3 | ~~Live/Mark (D10, improvement 3): freeze the live view (VNC or web) and mark it up with Collide callouts in the same tab~~ **Moved to Shatter Run 3 as the Collide sidebar in Shatter (Grant 2026-12-14).** | — | — | Run 3 |
| S4 | ~~Mobile ports for Hoard. Open port gets a **Show on phones** toggle, and the `shatter` command an option for it. `PortConnection` gains `showOnPhones`. The port is registered with Netting through the Draft contract (Hoard `packages/netting-api`, against a fake), and Shatter opens the same Netting proxy URL Hoard uses~~ **Moved to Shatter Run 3 (Netting change run) as SH5 (Grant 2026-12-14).** | — | — | Run 3 |
| S5 | ~~Clipboard moves to Jolt (J10, J11). Clipboard and Copies read through `@netting/jolt-client` (`list`, `subscribe`, `pin`, Pull). Shatter stops capturing clips itself and drops its port-3600 clip store; the old store's clips are migrated or left read-only (A)~~ **Moved to Shatter Run 3 as SH3 (Grant 2026-12-14).** | — | — | Run 3 |
| S6 | AI rule (2026-12-12). Frag in Shatter shows AI actions only through Netting core or a direct Claude connection, and hides them otherwise; Shatter D31's wording is updated | With neither reachable (fake), Frag's AI actions are hidden in Shatter; with the fake Netting core, requests go only there | — | Must |
| S7 | ~~Character picker in Shatter's Frag header (Frag ISSUES 22: "Collide/Shatter pickers Run 2")~~ **Dropped:** default builds have no Frag characters and no picker (Frag T15, Grant 2026-12-14). | — | — | Dropped |
| S8 | UltraVNC on Windows (ISSUES 16): Settings field for the `ultravnc.ini` path; the helper starts UltraVNC with it | Fake helper test; Windows check in `TESTER-NOTES.md` | — | Stretch |
| S9 | **Grant's Shatter feedback** on 0.1.0: [rows added as Grant gives them; each row needs his approval] | [per row] | — | Must (Grant sets the order) |
| S12 | **Demo launcher + app list** in a new folder `tools/iron-demo/` (owned by this run). **`tools/iron-demo/apps.json`** is the one list of demo apps (Grant 2026-12-14): per app its name, folder, build and serve commands, port and node. **The launcher runs on the Omen `[pc-1]` only (Grant 2026-12-14, replaces "only on the Netting Boxx"); the work laptop `[pc-2]` runs no apps and is used to test Shatter's VPN connection to the Omen.** It starts with Windows with no window (A), and the apps in the list run on that same PC. The Boxx is not involved until Netting OS is installed and the apps are set up for Netting (Shatter Run 3). The launcher serves the apps with their existing scripts and fakes. Ports (Grant): Hoard 4318 (`/hoard/`), Frag 4401, Distill 4402 (once Distill T13 exists), Jolt 4403, Burst 4404, Netting desktop 4405. API: `GET /status` (name, port, version, branch, running), `POST /apps/{name}/start`, `POST /apps/{name}/stop`. It binds `127.0.0.1` only (A: no calls from other PCs in Run 2); **it runs only the commands in `apps.json`, never a command sent in a request.** Each app's first run adds its own row to `apps.json` (Grant 2026-12-14) | `start hoard` answers on 4318 within 60 s and `stop hoard` frees the port; an app without a web build is listed as "no web build yet (Distill T13)"; a request naming an app or command not in `apps.json` is refused; nothing listens on `0.0.0.0`; no file under another `products/` folder changes; a row added to `apps.json` shows in `/status` without a restart | — | Must |
| S13 | **Builds panel** in Shatter (Grant 2026-12-14: close and start apps from Shatter wherever they are): a "Project Iron builds" section in the left panel lists every app in `apps.json` from **this PC's** launcher (`127.0.0.1`) `/status`, with status dot, version/branch and **Start**, **Stop** and **Open**. Start/Stop call the local launcher; Open opens the app as a web tab at `http://localhost:<port>`. With the launcher not running, the panel shows offline and says how to start it | Fake local launcher with 3 apps: 3 rows; Start turns a row green and Open shows the page; Stop turns it red within 5 s and closes nothing else; launcher stopped → offline message; Shatter never runs a process itself, only launcher calls | S12 | Must |
| S14 | **Device frame** for a web tab: Phone, Tablet and Fit, chosen from the session bar. Sizes (A): Phone 412 × 915 (Pixel 9 Pro), Tablet 834 × 1194 (iPad Pro 11"), Fit = today's view. The tab remembers its frame per app | Hoard in Phone frame: the page reports `innerWidth` 412; switching to Fit fills the view; the frame survives leaving and coming back to the tab | S13 | Must |
| S15 | ~~Feedback through Collide (Send to Collide)~~ **Dropped (Grant 2026-12-14):** Grant clips Shatter's window with the Collide app himself; Shatter has no feedback code. | — | — | Dropped |
| S16 | **Frag on demo tabs:** the Frag sidebar captures the demo tab in front and keeps one thread per app, keyed by page URL (Frag T9 document threads) | With Hoard and Frag tabs open, a shot of each lands in its own thread (the AI-hidden check is S6's, so S16 does not wait for S6) | S13 | Must |
| S10 | Windows test build 0.2.0 (offline installer, `resedit`, no Wine; as T11) | Installer and portable exe with the icon and version checked; not uploaded | All attempted | Must |
| S11 | Handoff | `HANDOFF.md` matches the board; draft PR into `development` | All attempted | Must |

**Order (Grant 2026-12-14):** S12, S13, S14, S16 (every app runs and can be demoed; highest priority), S10 early build check, then S6, the approved S9 rows, S2, S1, S8, then S10 (final build) and S11. In Run 3: S3 (Collide sidebar), S4 (SH5), S5 (SH3) and the rest of the Netting change list.

## Decisions (Grant 2026-12-14, "approved on all")

1. **S12–S14 and S16** approved (S12–S13 extended the same day: start and stop apps on any PC from Shatter through `tools/iron-demo/apps.json`) (S15 dropped the same day: Grant gives feedback by clipping Shatter with his Collide app; no code in Shatter), with the ports (Hoard 4318, Frag 4401, Distill 4402, Jolt 4403, Burst 4404, Netting desktop 4405) and the device sizes (Phone 412 × 915, Tablet 834 × 1194, Fit).
2. **Run 2 keeps the Shatter host on 3600** and does the demo goal. Retiring the host and the Netting change list (SH1–SH8 in `docs/netting-app-changes.md`, with S4 → SH5) become **Shatter Run 3**, once Netting core is installed on the Boxx. S1 (Headscale field) stays in Run 2.
   - **S5 moves to Run 3** with SH3 (Grant 2026-12-14). **S3 moves to Run 3** as the Collide sidebar in Shatter (Grant 2026-12-14).
3. **Open port stays mesh-only** (T9, ISSUES 18). Demo apps open from the Builds panel; Open port stays for one-off servers on other PCs.
8. **Run 3 note (Draft):** when Netting OS is installed on the Boxx and the apps are set up for Netting (Grant 2026-12-14), start/stop moves into Netting core and the per-PC launcher is retired.
9. **Launcher location (Grant 2026-12-14):** the demo launcher and its apps run on the Omen only, not on the Boxx; the work laptop tests Shatter's VPN connection to the Omen (a Run 2 manual check in `TESTER-NOTES.md`). Replaces "the launcher runs only on the Netting Boxx" earlier the same day.
4. **The run edits no other product's folder.** The launcher calls each app's existing scripts. Anything an app lacks goes to that app's own run.
5. **Distill builds its web version (Distill T13) next** in Distill Run 1, before T15, so Distill can be shown in Shatter and inside Hoard.
6. **D15 dropped:** Hoard takes over phone access (also Grant's voice Q&A answer).
7. **S7 dropped** (Frag T15: no characters or picker in default builds).

## Notes

- **Apache Guacamole for RDP** (START.md) is left out; it stays a later option.
- **Netting naming:** Shatter's host on 3600 stays until Netting core exists (Hoard OPEN-3). The real Netting host replaces it in a later run.

## Grant's answers (2026-12-14, ElevenLabs voice Q&A call)

- **This list (S1–S11): on hold.** Item 5 in `docs/run-queue.md` stays not ready. *(Superseded later the same day: Grant approved the list, see Decisions.)*
- **S5 (clipboard to Jolt):** run it in Run 2, not after Netting core. Jolt's clipboard is the only part of Jolt embedded in other apps; files are picked in the full Jolt app with "Open in Shatter" (Jolt T13, Grant 2026-12-14).
- **S8 (UltraVNC):** add the Settings field for the `ultravnc.ini` path; Grant still provides the file or its path.
- **D15:** dropped from Shatter; Hoard takes over phone access.
- **Effect of a Frag decision (Grant 2026-12-14):** default builds have no Frag characters and no picker (Frag T15), so **S7 (character picker in Shatter) is likely void**; confirm with Grant when the list comes off hold.

## Questions for Grant

1. Your S9 feedback on Shatter 0.1.0, one area at a time.
