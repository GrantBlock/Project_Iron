# Shatter Run 2 — task list

2026-12-12 · Planner (Irileth). **Draft (not yet approved by Grant).** Grant is going over his Shatter feedback in another chat. That feedback goes in **S9** and may change the rest. Until Grant approves this list, `docs/run-queue.md` item 5 stays not ready.

Sources for every row: `START.md` (D10, D15, D17, D34, R14, "Run 2 adds"), `products/jolt/SPEC.md` (J10, J11), `products/hoard/SPEC.md` ("Changes logged for other teams"), Frag `ISSUES.md` rows 17 and 22, Shatter `ISSUES.md` row 16, and the AI rule (`docs/agentic-dev-plan.md`, 2026-12-12).

## Starting state

- Shatter Run 1 is done (T1–T11, `shatter/run`, draft PR #13). Frag Run 1 added Frag to Shatter's right sidebar (T8b), on `frag/run` (draft PR #16).
- **Branch (A):** `shatter/run2` is cut from `origin/frag/run`, because that branch holds both Shatter Run 1 and the Frag adapter. Merge Grant's newest session branch into it. Task branches are `shatter/S<n>-<slug>`.
- Grant ran Shatter on Windows on 2026-12-12 and is testing it now. His Windows findings come through S9.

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
| S10 | Windows test build 0.2.0 (offline installer, `resedit`, no Wine; as T11) | Installer and portable exe with the icon and version checked; not uploaded | All attempted | Must |
| S11 | Handoff | `HANDOFF.md` matches the board; draft PR into `development` | All attempted | Must |

**Order (A):** S9 first (Grant's feedback), then S1, S6, S2, S3, S4, then S5 once Jolt's client kit exists, then S7 and S8, then S10 and S11.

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

1. Approve this list once your feedback is in S9, or change it in the feedback chat.
2. Does S5 (moving Shatter's clipboard to Jolt) belong in Run 2, or should it wait until Netting core and the Agent are real?
