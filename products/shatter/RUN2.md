# Shatter Run 2 — task list

2026-12-12, updated 2026-12-14 · Planner (Irileth). **Approved by Grant 2026-12-14 ("approved on all").** This replaces the 2026-12-14 voice Q&A "on hold". `docs/run-queue.md` item 5 is ready. S9 stays open: Grant's feedback rows are added as he gives them, and each new row needs his approval before the run builds it.

## Goal (Grant 2026-12-14)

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
| S3 | Live/Mark (D10, improvement 3): freeze the live view (VNC or web) and mark it up with Collide callouts in the same tab | Freeze → callouts → Save/Copy work like Collide; Live returns to the stream; Frag can ask about the marked frame | S2 | Must |
| S4 | ~~Mobile ports for Hoard. Open port gets a **Show on phones** toggle, and the `shatter` command an option for it. `PortConnection` gains `showOnPhones`. The port is registered with Netting through the Draft contract (Hoard `packages/netting-api`, against a fake), and Shatter opens the same Netting proxy URL Hoard uses~~ **Moved to Shatter Run 3 (Netting change run) as SH5 (Grant 2026-12-14).** | — | — | Run 3 |
| S5 | **Placement to confirm (see Decisions 2).** Clipboard moves to Jolt (J10, J11). Clipboard and Copies read through `@netting/jolt-client` (`list`, `subscribe`, `pin`, Pull). Shatter stops capturing clips itself and drops its port-3600 clip store; the old store's clips are migrated or left read-only (A) | The sidebar shows the fake Agent's clips; Pin goes to the fake Netting core; no clip capture code runs in Shatter; masked clips never show | Jolt Run 1 T8 (client kit) | Must if Jolt Run 1 is done, else Stretch |
| S6 | AI rule (2026-12-12). Frag in Shatter shows AI actions only through Netting core or a direct Claude connection, and hides them otherwise; Shatter D31's wording is updated | With neither reachable (fake), Frag's AI actions are hidden in Shatter; with the fake Netting core, requests go only there | — | Must |
| S7 | ~~Character picker in Shatter's Frag header (Frag ISSUES 22: "Collide/Shatter pickers Run 2")~~ **Dropped:** default builds have no Frag characters and no picker (Frag T15, Grant 2026-12-14). | — | — | Dropped |
| S8 | UltraVNC on Windows (ISSUES 16): Settings field for the `ultravnc.ini` path; the helper starts UltraVNC with it | Fake helper test; Windows check in `TESTER-NOTES.md` | — | Stretch |
| S9 | **Grant's Shatter feedback** on 0.1.0: [rows added as Grant gives them; each row needs his approval] | [per row] | — | Must (Grant sets the order) |
| S12 | **Demo launcher** in a new folder `tools/iron-demo/` (owned by this run). `pnpm demo <app>` or `pnpm demo all` builds each app's web build **with its existing scripts and fakes** and serves each one on its own port (A): Hoard 4318 (`/hoard/`, its own `fake/server.mjs`), Frag 4401, Distill 4402 (once Distill T13 exists), Jolt 4403, Burst 4404, Netting desktop 4405. It binds `127.0.0.1` by default; `--mesh` binds this PC's tailnet address, so another PC opens it with Open port. `GET /status` lists each app's name, port, version and git branch | Fake-free smoke test: `pnpm demo hoard` answers on 4318 within 60 s; `all` skips an app without a web build and names it ("Distill: no web build yet (Distill T13)"); no file under another `products/` folder changes; nothing listens on `0.0.0.0` | — | Must |
| S13 | **Builds panel** in Shatter: a "Project Iron builds" section in the left panel lists the apps from the launcher's `/status`, each with a status dot, version/branch and **Open**. Open opens the app as a web tab in the session in front, using the T7 web view (View only / Control rules unchanged). With the launcher not running, the panel says how to start it | Fake `/status` with 3 apps: 3 rows; Open shows the page in the viewing area; a stopped app turns red within 5 s; the panel never starts a process itself (A) | S12 | Must |
| S14 | **Device frame** for a web tab: Phone, Tablet and Fit, chosen from the session bar. Sizes (A): Phone 412 × 915 (Pixel 9 Pro), Tablet 834 × 1194 (iPad Pro 11"), Fit = today's view. The tab remembers its frame per app | Hoard in Phone frame: the page reports `innerWidth` 412; switching to Fit fills the view; the frame survives leaving and coming back to the tab | S13 | Must |
| S15 | **Feedback through Collide** (Grant 2026-12-14: feedback is given in Grant's own Collide app; Shatter gets no feedback functions of its own, only what sits in the **Collide side panel**). The Collide side panel (left panel) gains **Send to Collide**: it takes the frame of the tab in front (web, VNC or demo tab) and opens it in the Collide app as a new markup, named `<app>-<date>-<n>`, with the app name and page URL in its notes (A). Shatter keeps no feedback notes, files or Copy feedback; the markup comes back through T4's Collide transfer like any other Collide save | Send to Collide on a Hoard tab opens a new markup in the Collide app (fake Collide in tests) with the frame and the URL; no feedback UI exists outside the Collide side panel; nothing is written by Shatter except the hand-off to Collide; masked text is never sent | S13 | Must |
| S16 | **Frag on demo tabs:** the Frag sidebar captures the demo tab in front and keeps one thread per app, keyed by page URL (Frag T9 document threads) | With Hoard and Frag tabs open, a shot of each lands in its own thread; with no AI reachable, AI actions stay hidden (S6) | S6, S13 | Must |
| S10 | Windows test build 0.2.0 (offline installer, `resedit`, no Wine; as T11) | Installer and portable exe with the icon and version checked; not uploaded | All attempted | Must |
| S11 | Handoff | `HANDOFF.md` matches the board; draft PR into `development` | All attempted | Must |

**Order (Grant 2026-12-14):** S12, S13, S14 (Hoard and Frag can be demoed), then S15, S6, S16 (feedback through Collide), then S3, then the approved S9 rows, then S2, S1, S8, then S5 if it stays in Run 2 (Decisions 2), then S10 and S11. S4 is in Run 3; S7 is dropped.

## Decisions (Grant 2026-12-14, "approved on all")

1. **S12–S16** approved (S15 rewritten the same day: feedback goes through Grant's Collide app from the Collide side panel), with the ports (Hoard 4318, Frag 4401, Distill 4402, Jolt 4403, Burst 4404, Netting desktop 4405) and the device sizes (Phone 412 × 915, Tablet 834 × 1194, Fit).
2. **Run 2 keeps the Shatter host on 3600** and does the demo goal. Retiring the host and the Netting change list (SH1–SH8 in `docs/netting-app-changes.md`, with S4 → SH5) become **Shatter Run 3**, once Netting core is installed on the Boxx. S1 (Headscale field) stays in Run 2.
   - **Open (see Questions 1): S5.** In the voice Q&A earlier on 2026-12-14 Grant put S5 (clipboard to Jolt) in Run 2; the Run 3 approval above also covered S5. Until Grant answers, S5 stays on the Run 2 board, built last before S10. It is built against Jolt's client kit and fakes, and it must leave Shatter's clipboard working on Grant's PCs while the Netting Agent is not installed (A).
3. **Open port stays mesh-only** (T9, ISSUES 18). Demo servers on the same PC open through the T7 web view.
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

0. **S3 (Live/Mark) vs. your S15 rule:** S3 puts Collide callouts on a frozen frame inside Shatter's tab. With "no functions in Shatter unless in the Collide side panel", should S3 move into the Collide side panel (freeze + mark there), become Send to Collide only (drop S3), or stay as written?

1. **S5:** keep it in Run 2 (your voice Q&A answer, built last against fakes), or move it to Run 3 with the rest of the Netting change list?
2. Your S9 feedback on Shatter 0.1.0, one area at a time.
