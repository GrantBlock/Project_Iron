# Agentic Development Plan: Project Iron

Updated 2026-11-13 · Grant Block. Status files: `docs/progress-tracker.md`, `docs/current-issues.md`. **Draft (not yet approved by Grant)** except lines marked `[stated]`. Written for Claude in VS Code: open this file, then paste the starter prompt at the bottom.

Moved here from `GrantBlock/designengineering-ai` (`Builder v0.1/agentic-dev-plan.md`) on 2026-11-13. **Where paths point:** `agents/`, `docs/` and `.github/` are in this repository. Paths starting with `design/`, `designengineering-ai-docpack/`, and the files `CLAUDE.md` (working rules), `development-path.md`, `review-queue.md` and `AGENTS.md` are in `GrantBlock/designengineering-ai`, folder `Builder v0.1/`: the product plan, the prototype and the design system stay there.

Related (in `GrantBlock/designengineering-ai`, `Builder v0.1/`): `development-path.md` (Build automation section), `AGENTS.md` (roles), `CLAUDE.md` (working rules), `review-queue.md` (RQ21).

## Decided so far

- [stated] 2026-11-12: Feature notes live in `design/specs/`, one file per page, like `P08-3D-Designer-Spec.md`.
- [stated] 2026-11-12: Agent sessions run on a schedule, to stay within usage limits and keep Grant's business hours free.
- [stated] 2026-11-12: Four roles: Planner, Coder, Reviewer, Tester.
- [stated] 2026-11-12: The coder `CLAUDE.md` and the issue template wait until Grant finishes the prototype review.
- [stated] 2026-11-13: The build project is named **Iron** (Grant).
- [stated] 2026-11-13: Agent names: Planner **Irileth**, Coder **Hrongar**, Reviewer **Farengar**, Tester **Lydia** (Grant). Agents sign their issue and pull request comments with their name and role, for example "Hrongar (Coder)".
- [stated] 2026-11-13: Iron's process starts with six steps: 1 Project Setup, 2 Design System, 3 Editor Layout Shell, 4 Sidebar UI, 5 Auth Setup, 6 Database Schema (Grant).
- [stated] 2026-11-13: Iron step 3 (Editor Layout Shell) means the content panels inside the common UI: Projects, Designer, Builder and the rest. Each panel needs a feature spec built from its prototype (Grant).
- [stated] 2026-11-13: Project Iron moved to its own repository, `GrantBlock/Project_Iron` (Grant).
- [stated] 2026-11-13: Time zone is Central (Grant). Business hours 7am to 6pm are assumed (A).
- [stated] 2026-11-13: Agents keep taking work each night until usage reaches 75%, leaving 25% for Grant's own work (Grant). How usage is measured is a Draft below (Usage limit).
- [stated] 2026-11-13: Role files live in `agents/`, and GitHub labels are the hand-off between agents (Grant).
- [stated] 2026-11-13: Do not draft the feature specs yet; Grant reviews the dev plan first (Grant).
- [stated] 2026-11-13: Agent Chat (first named Project Chat) is the local app where Grant reads agent reports and chats with the agent, one project at a time; source in `tools/project-chat/` (Grant).
- [stated] 2026-11-13: Agent Chat runs as a server on one PC; Grant's other computers connect to it (Grant).
- [stated] 2026-11-13: Agent Chat AI replies run through the local `claude` CLI on Grant's Claude subscription, not a metered API key (Grant).
- [stated] 2026-11-13: Agent Chat keeps the newest 30 messages per project (Grant).
- [stated] 2026-11-13: Only Lydia's morning report posts into Agent Chat (Grant).
- [stated] 2026-11-13: Cloud sessions cannot reach Grant's PC, so the morning report goes through GitHub: Lydia comments on issue #2 "Nightly report" and Agent Chat pulls it in (Grant). Answers open question 1 (option C). Format: `docs/morning-report.md`.
- [stated] 2026-11-13: No Agent Chat `.exe` builds unless Grant asks and approves (Grant).
- [stated] 2026-11-09: Claude builds; Grant decides and reviews results, not code. No throwaway work.
- [stated] 2026-11-15: Collide layout (prototype `products/collide/layout-prototype.html`): chat is home on the right; the left panel holds snips, zips and roles only; chats change from a switcher on the chat name (a list is enough); the Reports button is removed (Grant).
- [stated] 2026-11-15: Collide opens one item at a time (snip, file or role files) as a workspace with Save and Close (Grant).
- [stated] 2026-11-15: Collide themes Dark, Light and Aura apply to the whole app (Grant).
- [stated] 2026-11-15: Snip callout note boxes start slightly off the shape's centre line so every arrow is angled, about 20°, box above the line. Markdown page callouts (box and circle, no arrow) stay as they are (Grant).
- [stated] 2026-11-15: Collapsing Collide moves Recents and Chat to the right. Windowed: the window shrinks to those two panels, and a new or opened snip fits to the canvas. Maximized: a blank canvas fills the rest of the window (Grant).
- [stated] 2026-11-15: Agent files are edited in Collide and belong to a role with no personality (Planner, Coder, Reviewer, Tester) in the software project it works in, such as Project Iron (Grant).
- [stated] 2026-11-15: Collide stores everything in a Collide folder in the project it is working on, or in the server app's storage until it is deleted automatically after [number of files] (Grant).
- [stated] 2026-11-15 (later the same day; replaces the chat, switcher, Reports and role-file lines above): Collide has no agent chat for now; a project-based agent chat may come later. Agents are worked on separately from Collide (Grant).
- [stated] 2026-11-15: Collide is Collide Snip plus the Zip editor, with storage on the server (Grant).
- [stated] 2026-11-15: Collide run 2 is redone from the last merge as a straight move from Tauri/Rust to Electron/Node, with no change in what Collide does (`products/collide/RUN2.md`) (Grant).
- [stated] 2026-11-15 (replaces "one item at a time" above): Collide's canvas has tabs. Each tab shows a dot for changed or saved, and closing a tab with unsaved changes asks first on a splash screen (Grant).
- [stated] 2026-11-15: Collide sidebar order is New snip (with delay), Add snip (with Current or Behind), Open, Search; the All / Snips / Zips chips are removed (Grant).
- [stated] 2026-11-15: Add snip adds a capture to the open canvas. Current takes a new screenshot of the program that is open; Behind hides Collide and captures the screen behind it, like New snip (Grant).
- [stated] 2026-11-15: Collide Snip toolbar drops Canvas snip, Open file and the shaded rectangle and ellipse tools. Annotation colours and note bubbles use Aura themes (Grant).
- [stated] 2026-11-15: Each callout card has number and type, hide text, hide bubble, hide outline, a grip to reorder, and a Fill percentage (0% means no fill) in place of shading and transparency. Arrows to an ellipse end on its edge (Grant).
- [stated] 2026-11-15: Add snip places the capture beside the image and the canvas grows; the added image stays selectable and movable. Shapes resize more easily; added images resize with their aspect locked (Grant).
- [stated] 2026-11-15 (replaces "Annotation colours and note bubbles use Aura themes" above): annotations use the same four colours in every theme, red, blue, yellow and gray, as material-style gradient buttons in a white box, with no theme changer; note bubbles are white boxes (Grant).
- [stated] 2026-11-15: Collide Snip and the Markdown editor have a Line tool. The Markdown editor has the common shape tools (select, box, circle, line, X mark, colours, stroke, resize, undo/redo, delete), a Copy to clipboard as PNG for the marked-up page, and its Copy and Canvas snip stay inside the visible area (Grant).
- [stated] 2026-11-15: After a shape is drawn, no colour stays selected, so the next shape's colour can be picked. Esc returns to the Select tool (Grant).
- [stated] 2026-11-15: Collide remembers the last selected colour and line thickness; going back to a drawing tool after finishing (for example Select, then Circle) brings them back (Grant).
- [stated] 2026-11-15: The New snip delay and the Add snip Current / Behind choice are toggles, not drop-downs (Grant).
- [stated] 2026-11-15: The Markdown markup has the same leaders and callout card editing as the image markup. New tools go to both editors from now on. Both get Pen and Highlighter tools (Grant).
- [stated] 2026-11-15: Pasting an image works like inserting one, in both the image editor and the Markdown editor (Grant).
- [stated] 2026-11-15: Pens, highlighters and added images appear in the callout list without numbers or bubbles. The list runs front to back, and callout numbers follow front-to-back order instead of the order they were added (Grant).
- [stated] 2026-11-15: An eraser for pen and highlighter removes the whole stroke and leaves shapes alone (Grant).
- [stated] 2026-11-15: In the Markdown markup, shapes can start in the margin beside the page, and Ctrl + mouse wheel zooms the page (Grant).
- [stated] 2026-11-15: The canvas can be saved as its own file type, a Collide file with the extension `.collide`, holding the source files and the markup so it reopens editable (Grant). Package layout is Draft (not yet approved by Grant): manifest.json, sources/, preview.png.
- [stated] 2026-11-15: Collide callout numbers count up as callouts are added (counted from the back), so existing numbers stay (Grant). Replaces "numbers follow front-to-back order" above for the direction.
- [stated] 2026-11-15: PDF is in Collide's scope for the scheduled run (RUN3 task T38), kept to the smallest version (Grant).
- [stated] 2026-11-15: T38 scope approved: a PDF works the same as the other formats: open, mark up, save in a `.collide`, export in its own format (PDF), Copy as PNG; no text editing, forms or OCR (Grant).
- [stated] 2026-11-15: Collide Run 2 (Tauri/Rust to Electron/Node) and Run 3 (build the prototype, tested against it, with PDF) are one run, scheduled at 2:45 AM Central (Grant).
- [stated] 2026-11-15: The Snip canvas shows a print area marker; notes may go over it. Autofit works with the annotations on a tighter margin (Grant).
- [stated] 2026-11-15: Annotation bubbles can stack to the right, top, bottom or left of another bubble (Grant).
- [stated] 2026-11-15: Collide's scroll bars follow the theme. With a drawing tool on, a click outside the view area goes back to the Select tool (Grant).
- [stated] 2026-11-15: The Markdown markup toolbar uses the Snip toolbar's layout (tools, colours, stroke; undo/redo and actions on the right). The Markdown editor gets Edit / Preview, an unsaved mark, Save, full width and hide-toolbar buttons, and Heading, List, Table, Label and Num list tools (Grant).
- [stated] 2026-11-15: Canvas snip is removed from Collide (Snip and the Markdown editor). The Open markup (folder) button is removed from the Snip toolbar; the sidebar Open covers it (Grant).
- [stated] 2026-11-15: Items in the left panel can be deleted (Grant). Assumed (A): the snips and zip files in Recents, since Collide has no chats; a splash screen asks first.
- [stated] 2026-11-15: The scheduled Collide run is approved. It is paced for the 5-hour usage limit: session 1 at 2:45 AM Central, session 2 at 7:45 AM Central (5 hours later) continues from `HANDOFF.md` on `collide/run` (Grant).
- [stated] 2026-11-15: Each agent runs on the model that fits its role: Planner (Irileth) Opus 5.5; Coder (Hrongar) Fable 5.2 at high effort; Reviewer (Farengar) Opus 5.5; Tester (Lydia) Sonnet 5.5; read-only file searches Haiku 5.5 (Grant asked for the optimal model per role; the split is Claude's recommendation).
- [stated] 2026-11-15: Every agent run checks it can push before it starts work, and stops at once if it cannot. Before any overnight run, a short test run creates the branch and posts "ready" on issue #2 so Grant sees it working before he leaves it. Reason: the first scheduled Collide run had no repository access and did nothing (Grant).
- [stated] 2026-11-16: Collide run session 2 (T32 onward) starts at 1:00 AM Central on 2026-11-17, with the Coder (Hrongar) on Opus 5.5 instead of Fable 5.2 (Grant).
- [stated] 2026-11-17: In Collide, Add snip (Current and Behind) shows the same drag box as New snip, and the box is added beside the image. Added and pasted images have a Crop button in their callout card that re-crops them from the whole capture (Grant). Assumed (A): the crop keeps the image's scale and position; Reset returns to the whole capture.
- [stated] 2026-11-17: Collide is packaged for coworkers as a Windows installer (per-user, no admin, Start menu and desktop shortcuts) plus a portable exe, with an install note (`products/collide/INSTALL.md`) (Grant). Assumed (A): version 0.1.0, unsigned for now.
- [stated] 2026-11-17: The real Collide app shows no sample tags; Tags lists the tags on the snips in Recents and is hidden when there are none (Grant).
- [stated] 2026-11-17: Collide is distributed with a web installer and updates itself from a static release folder on Cloudflare R2 (bucket `collide-releases`, public `r2.dev` address). Settings has an Updates section (Grant). Assumed (A): checks on start and every 6 hours, downloads in the background, installs on restart or quit, automatic checks on by default; the portable exe does not update; a self-contained offline installer stays available with `pnpm dist:offline`.
- [stated] 2026-11-17: Collide 0.1.1 published to the Cloudflare release folder, to test updates from 0.1.0 (Grant).
- [stated] 2026-11-17: The next scheduled run builds Lite (P16) as a working Electron app from its standalone prototype, tested against the prototype like the Collide run. Brief: `products/lite/RUN.md`; prototype copy in `products/lite/prototype/`. Schedule to be set by Grant after reading the brief (Grant).
- [stated] 2026-11-17: Lite run scope: the prototype's sample content is built in (no Builder or package format work); the Assistant keeps the prototype's canned answers (no on-device model; D12 stays open); 3D viewer is Three.js (D8) with simple generated sample models; Search, document pages, the under-900px tabs and Open a folder from disk work for real (Grant).
- [stated] 2026-11-17: Lite lives in `products/lite/` as its own Electron app on Collide's stack (pnpm, Vite, TypeScript, Vitest, Playwright, portable `.exe`); same roles and task loop as the Collide run, with the Coder on Opus 5.5 (Grant).
- [stated] 2026-11-19: Collide improvements from Grant's testing (scope items 1 to 8 in `docs/collide-improvement-plan.md`) run as Run 4, brief `products/collide/RUN4.md`, tonight (Grant). Must-have T41 to T43 (callout fixes, snip capture, autosave and Recents), then T44 to T46 if usage remains, T47 handoff last. Coder on Opus 5.5.
- [stated] 2026-11-19: Settings gets an Enable Connected mode button; the top-left "Connected" pill shows only when it is enabled (off light = not connected, green = server reached). Connected mode itself and the server stay unbuilt (Grant). Assumed (A): "reached" is a reachability check of the saved address.
- [stated] 2026-11-19: Save as: TXT and MD for Markdown tabs only, PDF for every tab. Copy on a PDF tab copies the page nearest the centre of the view. Undo after deleting a callout restores its original number (Grant). Assumed (A) for the Undo reading.
- [stated] 2026-11-19: Autosave re-saves only inside `Documents\Collide\Markups`; source files opened from elsewhere are never autosaved (Grant).
- [stated] 2026-11-19: Grant approved every open (A) default and question in `products/collide/ISSUES.md` (rows 3 to 47, except row 10 deferred to the accessibility spec and row 30, a manual Windows check) and in `products/lite/ISSUES.md` as stated or built ("approve on everything"). Rows are marked Resolved, not deleted. Includes the Run 4 assumptions (rows 44 to 47).
- [stated] 2026-11-19: Lite's run branches (`lite/run`) are merged into the session branch with the Collide work (Grant). Where the Lite brief or prototype copy conflicted, `lite/run`'s version was kept.
- [stated] 2026-11-19: The improved Collide (Run 4, T41 to T46) is built in this session, in task order, rather than waiting for the 2:45 AM run (Grant).
- 2026-11-19 (record, not a decision): Run 4 T41 to T46 were built and merged into the session branch (Coder Opus 5.5, tests first, each reviewed by the Planner); T47 handoff written. Three reference specs fail on the app by design until Grant decides ISSUES 53. No pull request is open yet.
- [stated] 2026-11-20: Collide Appearance is simplified to five swatches with a Match system on/off switch; lightest to darkest: Paper (system light), Lichen, Ash, Slate, Dark (system dark) (Grant). Assumed (A), ISSUES 56: a swatch turns Match system off; the other Aura grounds are no longer offered.
- [stated] 2026-11-20: Collide: the plain `F` key fits the canvas; the collapse button reduces the app to the compact view (brand row, New snip with delay, Add snip with Current/Behind, Open, New file) and swaps back to the full app (Grant). Ticket `products/collide/tickets/T48.md`.
- [stated] 2026-11-20: Collide Markdown tabs get one live editor: type directly in the rendered page with the Markdown marks visible; the Edit/Preview toggle goes away. Uses CodeMirror 6 as a new dependency (Grant: "use code mirror"). Assumed (A): marks always visible; callouts stay where drawn. Ticket `products/collide/tickets/T49.md`.
- [stated] 2026-11-20: Collide header buttons Save, Save source, Save as and Copy become icon-only when the window is small, and the full app gets a minimum window size that fits the toolbars (Grant). Ticket `products/collide/tickets/T50.md`.
- [stated] 2026-11-20: Coding on T48 to T50 waits until 1:00 AM Central (Grant); queued as a scheduled task.
- [stated] 2026-11-20: When T48 to T50 are complete, Collide is built into an installer and a portable exe so Grant can test the installed program (Grant). Assumed (A): version 0.2.0; uploaded to the `windows/test/` folder of the release bucket only, never to the live update feed or the stable download links; releasing to the live feed is Grant's separate go. Ticket `products/collide/tickets/T51.md`.
- [stated] 2026-11-20: In Appearance, Paper (and Match system on a light computer) uses the Aura paper colours instead of the old Collide Light, which Grant liked less (Grant). Ticket `products/collide/tickets/T52.md`; queued for the 1:00 AM run.
- [stated] 2026-11-14: Collide keyboard shortcuts (incl. Ctrl+Shift+C Copy and Ctrl+0 fit-to-window) are decided later in an accessibility spec; current bindings are provisional.
- [stated] 2026-11-14: Collide callouts: every rectangle, ellipse and new Point gets a numbered note box placed outside the image on the nearest side (stacked, draggable), with an arrow to the shape; box width is adjustable and height fits the text; edit on canvas (double-click) or in the Callouts panel; empty boxes are left out of Copy/Export. Toolbar becomes Select, Rectangle, Ellipse, Point (Arrow, Text, Callout tools removed); old markups with those shapes still open and display (Grant).
- [stated] 2026-11-14: Collide: a callout with an empty note still shows its number (as a chip) and arrow in the editor, Copy and Export. A "Hide #" toggle in the Callouts sidebar leaves a callout's number box and arrow out of Copy/Export (dimmed in the editor); per callout (A) (Grant).
- [stated] 2026-11-14: Collide adds an X mark (remove) tool and filled rectangle / filled ellipse tools; fills are solid in the chosen colour; all three get numbered note boxes like the other shapes (Grant).
- [stated] 2026-11-14: Grant asked this session to merge `claude/peaceful-babbage-04aj3j` into `development` (Collide Windows fixes, note boxes, new tools); test notes for Lydia in `products/collide/TESTER-NOTES.md` (Grant).
- [stated] 2026-11-14: Collide copies a finished snip to the clipboard automatically, like Snipping Tool (Grant).
- [stated] 2026-11-14: Collide adds Canvas snip (drag a box on the canvas; the area with markups is copied and opened as a new markup) and a New snip delay (No delay / 3 / 5 / 10 s, as in Snipping Tool; editor hidden during the delay; also applies to Ctrl+Alt+S (A)) (Grant).
- [stated] 2026-11-14: Collide: right-click drag pans the canvas view (Space + left-drag still works); no context menu on the canvas (Grant).
- [stated] 2026-11-14: One app named Collide, with sections Collide Snip and Collide Chat (Agent Chat moves in). Collide moves from Tauri to Electron + Node first, then Agent Chat becomes Collide Chat; server on port 3500 with Server/Connected modes like Agent Chat; autosave on the server; laptops keep local sessions in the left sidebar with a save-to-server icon and auto-retry; single user (Grant); AI queue 2; required access code. Run brief: `products/collide/RUN2.md` (Grant).
- [stated] 2026-11-14: Collide adds a third section, Collide Editor: unpack a zip, open and edit its Markdown files with images, insert images from snip saves, repack the zip. Collide is a hosted chat and product editor custom built for Grant's multi-PC, multi-chat-session AI development workflow (Grant).
- [stated] 2026-11-14: Collide Editor opens zips of any file type with a sub-folder tree (e.g. a zipped VS Code project), edits text/code and Markdown, inserts snips, repacks. Approved deps: fflate, markdown-it. Collide Editor runs before server markups and access codes (Grant).
- [stated] 2026-11-17: The next scheduled run builds Lite (P16) as a working Electron app from its standalone prototype, tested against the prototype like the Collide run. Brief: `products/lite/RUN.md`; prototype copy in `products/lite/prototype/`. Schedule to be set by Grant after reading the brief (Grant).
- [stated] 2026-11-17: Lite run scope: the prototype's sample content is built in (no Builder or package format work); the Assistant keeps the prototype's canned answers (no on-device model; D12 stays open); 3D viewer is Three.js (D8) with simple generated sample models; Search, document pages, the under-900px tabs and Open a folder from disk work for real (Grant).
- [stated] 2026-11-17: Lite lives in `products/lite/` as its own Electron app on Collide's stack (pnpm, Vite, TypeScript, Vitest, Playwright, portable `.exe`); same roles and task loop as the Collide run, with the Coder on Opus 5.5 (Grant).
- [stated] 2026-11-17: Lite uses a frameless window with the prototype's drawn window buttons (Grant).
- [stated] 2026-11-17: Lite fixes two prototype quirks: the suggested question "What do I do before servicing the gearbox?" gets its real answer, and open/closed folders stay as they are when an item is selected or a search runs. The other two quirks (repeated citation chip, highlights after opening a result) stay as in the prototype (Grant).
- [stated] 2026-11-17: Lite shows Markdown formatted with markdown-it (raw HTML off); markdown-it is added to Lite's dependency list (Grant).
- [stated] 2026-11-20: Two teams. Team A (main Claude account): Lydia (Tester), Hrongar (Coder), Farengar (Reviewer). Team B (second Claude account, `claude-work` CLI, same GitHub user): Belethor (Tester), Ysolda (Coder), Carlotta (Reviewer). One planner (Irileth) and one issue queue for both; each issue carries `team-a` or `team-b` (Grant).
- [stated] 2026-11-20: Reviewers cross-review: Farengar reviews Team B's pull requests and Carlotta reviews Team A's (Grant).
- [stated] 2026-11-20: One combined morning report; Lydia is the spokesperson and reports for both teams on issue #2 (Grant).
- [stated] 2026-11-20: Lanes are not fixed: the planner assigns each run's issues to `team-a` or `team-b` and names each team's folders in the run brief (Grant).
- [stated] 2026-11-20: Role files approved: `agents/teams.md`, `planner.md`, `tester.md`, `coder.md`, `reviewer.md` (one file per role, shared by both teams). Tester branch prefixes `tests/` and `tests-b/`; Belethor posts Team B's input for Lydia on issue #2 by 6:15am (Grant).
- [stated] 2026-11-20: Team A runs as five scheduled tasks on the main account from the night of 2026-11-20 (Central): Lydia 5:44pm and 4:44am, Hrongar 7:44pm and 2:44am, Farengar 12:47am; one-line prompts per `agents/teams.md`; models as in Roles: Lydia Sonnet 5.5, Hrongar Fable 5.2, Farengar Opus 5.5 (Grant).
- [stated] 2026-11-20: Test pull requests are merged by Grant in the evening (about 6:30pm to 7:40pm) so the testers can label issues `ready` before the coders start (Grant).
- [stated] 2026-11-20: Grant asked to merge the unmerged remote branches. All of them are already contained in `claude/hopeful-rubin-82u2jg` (Collide runs 1 to 4, Lite run, Grant's sessions); the `task/*` branches were squash-integrated through `collide/run` and `lite/run`. `task/T48-fit-key-compact` (WIP, stopped by Grant) is left out (Grant).
- [stated] 2026-12-10: Collide icon replaced with Grant's new navy/blue mark: `collide-icon-512.svg` and `favicon.svg` in the design system, Electron `icon.png` (512) and `icon.ico` (16–256) regenerated from it (Grant).
- [stated] 2026-12-09: Designer run: build the P08 3D designer as a mesh viewer with a chat editor, in `products/designer/` (brief `products/designer/RUN.md`, prototype copy in `products/designer/prototype/`). Next.js + TypeScript only, no Java; Meshy for mesh generation behind an adapter; Opus 5.5 for the Planner session, Coder and Reviewer; run at 1:00 AM Central on 2026-12-10 (Grant). Assumed (A): Tester on Sonnet 5.5; fake mesh provider and recorded Claude replies tonight, no paid calls; session 2 at 6:00 AM.
- [stated] 2026-12-09: Opus 5.5 is the standard model for every agent role (Planner, Coder, Reviewer, Tester) on both teams and in scheduled runs, including tonight's Designer run; it replaces the Fable 5.2 Coder and Sonnet 5.5 Tester in the 2026-11-15 line (Grant). Assumed (A): read-only file searches stay on Haiku 5.5; the Designer app's chat editor also uses Opus 5.5.
- [stated] 2026-12-09: The Designer app uses placeholders for the Meshy and Anthropic API keys (`MESHY_API_KEY`, `ANTHROPIC_API_KEY`, `.env.example`); with a placeholder it runs on the fake mesh provider and recorded Claude replies (Grant). Assumed (A): the Meshy client is written from the public v2 Text to 3D API and marked unverified until a real key is added.
- [stated] 2026-12-09: Designer is built standalone first, then integrated into the website as the Design page at `/design`. Tonight's run lays it out as a package (`products/designer/packages/designer/`, the feature) and a thin standalone shell (`products/designer/app/`); the shell passes in storage, sign-in and keys, so the website can pass in Vault, Clerk and the wallet later (Grant).
- [stated] 2026-12-10: Netting is renamed **Shatter** and uses Grant's new shatter icon (`products/shatter/design/icons/`): the coloured white-on-olive icon outside the app, and inside the app a plain mark that always matches the text colour (white on dark themes). Shatter Run 1 (brief `products/shatter/START.md`, setup `products/shatter/RUN.md`, design copy `products/shatter/design/screens/`) runs at 10:00 PM Central on 2026-12-10, session 2 at 3:00 AM, all roles on Opus 5.5, integration branch `shatter/run` (Grant). Assumed (A): D9 and D27 to D29 use the brief's recommended defaults; placeholders for the PCs, tailnet names and folders.
- [stated] 2026-12-10: Shatter brief v9 replaces v6 (`products/shatter/START.md`). D30: the right sidebar holds, top to bottom, Frag header, Clipboard, Copies, Frag chat history and a fixed message box. D33: Frag is built in a later run; Run 1's right sidebar has Clipboard and Copies only (Grant). Assumed (A): D34 option a (Collide only through its save folders in Run 1).
- [stated] 2026-12-10: Shatter's tray icon is the coloured white-on-olive logo. The Frag brief and run wait until Grant has designed the Frag prototype (Grant).
- [stated] 2026-12-10: Shatter open decisions take the recommended defaults: D9 screens 1–3 (with 1b–1e) plus improvements 1, 2, 4, 5, 6 and the D30 right sidebar; D27 session-end hook into the inbox folder plus the copy field; D28 watch Collide's save folders; D29 capture what Grant copies, tagged by app; D34 Collide only through its save folders in Run 1 (Grant).
- [stated] 2026-12-11: Frag is scaffolded from the Collide shell like Shatter (branch `frag/run`), with no left panel, Appearance and Settings in the top bar, and the chat in the right panel; the Frag circle is an always-on-top desktop button that minimizes Frag if open and snapshots the screen it sits on, replacing START.md's "never capture outside a viewing area" for that button.
- [stated] 2026-12-11: Shatter Run 1 continues tonight (2026-12-11, 10:00 PM Central) with usage stretched: Tester and Reviewer on Sonnet 5.5, Planner and Coder on Opus 5.5, hourly wakes that resume the run after a usage-limit stop; Frag Run 1 moves to the night of 2026-12-12 (Grant). Assumed (A): leaner loop and task order in `products/shatter/RUN.md` "Night 2".
- [stated] 2026-12-11: Collide logo split: the blue icon is for use outside the app (Electron `icon.png`/`icon.ico`, `collide-icon-512.svg`, `favicon.svg`); inside the app UI (sidebar, blank canvas, splash) the logo is the black `collide-mark-app.svg` (Grant).
- [stated] 2026-12-11: The in-app Collide mark always matches the font colour (`--t1`): black in light themes, white in dark. White copy added as `collide-mark-app-white.svg` (Grant).
- [stated] 2026-12-11: The next Collide release is 0.1.2 (new icon and in-app mark); `package.json` bumped. T51's proposed 0.2.0 is superseded (Grant).
- [stated] 2026-12-11: The out-of-app Collide icon is now blue `#4C87C4` with off-white `#F3F2EF` scatter: `collide-icon-512.svg`, `favicon.svg`, Electron `icon.png` and `icon.ico` regenerated (Grant).
- [stated] 2026-12-10: Frag brief v8 added as `products/frag/START.md`; run setup `products/frag/RUN.md`. Frag Run 1 runs the night of 2026-12-11 (Central), once Grant's Frag design is done during the day (Grant). Assumed (A): prep check 8:30 PM, session 1 10:00 PM, session 2 3:00 AM; integration branch `frag/run`; open decisions D1–D25 and Shatter D31–D32 take the recommended defaults unless Grant answers; Shatter half of T8 only if Shatter Run 1 built the right sidebar and a viewing area.
- [stated] 2026-12-11: Frag Run 1 moves one night later, to the night of 2026-12-12 (prep 8:30 PM, start 10:00 PM, session 2 3:00 AM 2026-12-13), so Shatter Run 1 can finish first; the start also checks that Shatter Run 1 has finished. The design gate stays (Grant, relayed by the Shatter planning session).
- [stated] 2026-12-11: Morning report format (`docs/morning-report.md`) approved; no 6:30am phone notification; business hours 7am to 6pm Central confirmed; Claude Code runs on a Claude Pro subscription (Grant).
- [stated] 2026-12-11: Grant does not use Agent Chat; no pull request for `claude/intelligent-brown-2hlzyu` (Grant).
- [stated] 2026-12-11: Windows builds may set the exe icon and version without Wine, using the `resedit` dev dependency in an `afterPack` step (`win.signAndEditExecutable: false`), for Shatter T11 and for Collide's test build (Collide ISSUES 63) (Grant).
- [stated] 2026-12-11: Shatter's "What Grant still needs to provide" items (host PC, tailnet names, Collide save folders, Claude Code project folders, sessions, ports, summary wording, Control rule) are Settings fields in the app, filled automatically where Shatter can find them (Tailscale status, Collide's settings); placeholders until Grant fills them in (Grant). Shatter Run 1's (A) rows in `products/shatter/ISSUES.md` are approved as built (Grant).
- [stated] 2026-12-11: Frag design: the "Frag prototype" artifact and the newest "Frag app favicon design" canvas; Frag D1–D25 and Shatter D31–D32 use the brief's recommended defaults (Grant).
- [stated] 2026-12-11: Designer: yes to PR #11 / issue #2 questions 1–6; Meshy (domains, key, Pro plan) is held until it is really needed (Grant).
- [stated] 2026-12-11: Collide 0.1.2 is marked "build 0.1.2 on Windows" (Grant). Collide Run 4 decisions (ISSUES 50, 52–54), the other owed Collide decisions and the 3D viewer Ollama question are delayed (Grant).
- [stated] 2026-12-11: Team A's Farengar 12:47 AM and Lydia 4:44 AM scheduled tasks are paused for the Shatter night of 2026-12-11; Team A's schedule is to be corrected (Grant).
- [stated] 2026-12-11: New app **Hoard**: the mobile app for working with Shatter (formerly Netting) from phones and tablets. Logo: speckled Celtic stater (beaded rim, triskele), white on antique gold `#9A7420`, in `design/app-icons/Hoard/` (Grant). Brief stub `products/hoard/README.md`; scope not yet set.
- [stated] 2026-12-11: App priorities: Collide, Shatter, Frag, Jolt, Hoard (Grant). Lite and Designer are parked. Roadmap draft `docs/app-roadmap.md`; Collide's test build (T51 with `resedit`) goes first on the night of 2026-12-11, before Shatter.
- [stated] 2026-12-11: **Netting OS** comes last, after Hoard: it connects all the prototypes (Collide, Shatter, Frag, Jolt, Hoard) together (Grant). The Netting name, retired for the app now called Shatter, goes to Netting OS (A); its logo is the Netting web icon (draft) (A).
- [stated] 2026-12-11: Designer is left out of the app roadmap: it belongs to Design Engineering AI (DEAI) and was a fill-in run (Grant).
- [stated] 2026-12-11: Grant upgraded to the Max plan. Shatter Run 1 night 2 (Collide test build first) started at 9:16 PM Central instead of 10:00 PM (session_01EJCU4F5MfagQ2JhbYAKJyE); hourly resume checks stay (Grant). Assumed (A): the night 2 model mix (Tester and Reviewer on Sonnet 5.5) stays for this night.
- [stated] 2026-12-11: The plan is Claude **Max 5x** ($100/month) (Grant). One product run a night, as in `docs/app-roadmap.md`; no parallel runs.
- [stated] 2026-12-11: Tester and Reviewer stay on Sonnet 5.5 (Coder and Planner on Opus 5.5) for the app runs on Max 5x (Grant). Hoard targets Android, iOS and iPadOS (Grant). The Jolt and Hoard briefs are being written in other chats (Grant).
- [stated] 2026-12-12: Collide Save, Save as and Copy (Grant): Copy on a Markdown or PDF tab puts the file itself on the clipboard, to paste into a chat (no PNG of the page; a snip still copies its picture). Save on every tab writes the file as it is straight into Downloads, no dialog. Save as shows the save dialog in Downloads and the tab takes the name chosen. An untitled file is named after its first heading, else its first words, on Save and Save as.
- [stated] 2026-12-12: **Netting core** is the AI of the ecosystem (part of Netting OS (A)). Its speech services and talk-through voice agent are specified in `products/netting/VOICE.md` (draft v2); tasks V1–V9 go on Netting core's Run 1 board. Netting core has no brief yet; stub `products/netting/README.md` (Grant).
- [stated] 2026-12-12: Voice is self-hosted only: no ElevenLabs or other voice vendor, and no provider options until Grant picks the tech stack. Speech-to-text is NVIDIA Parakeet TDT 0.6B v3 on the Netting host GPU. Draft picks: Kokoro-82M (text-to-speech), Pipecat (orchestration), WebRTC over the tailnet. Transcription jobs (`POST /transcribe`) serve recordings from Hoard and Distill (Grant).
- [stated] 2026-12-12: Talk-through: any pasted issues file (no set format); Netting core extracts the issue list, confirms it, walks each issue and writes an answer only after a spoken or explicit yes, into an appended dated Answers section; the pasted text is never changed. Modes Push to talk (text replies) and Call (hands-free, spoken, interruptible), switchable mid-session (Grant).
- [stated] 2026-12-12: Roles: Netting core is the AI; Frag is the use case and storage for contextual AI (each talk-through is a Frag session: audio, timed transcript, summary, `issues.json`, `decisions.json`); Distill edits context; Hoard is the voice client; Jolt stores files (Grant).
- [stated] 2026-12-12: **AI rule for every app** (Collide, Shatter, Frag, Jolt, Hoard, Distill): Netting core does all AI processing. With no Netting host reachable, an app shows AI actions only if that device is connected to Claude directly; otherwise they are hidden. Voice and transcription need the host. Replaces Frag D1 (Claude Code CLI on the PC that asks), Shatter D31's wording and Collide's per-PC Ollama / Claude API picker (Grant). Draft (not yet approved by Grant): `POST /v1/ai/run { action, input, ... }` → streamed text on the host's configured AI service. Assumed (A): Frag Run 1 builds T4 with a Netting core stub plus the direct-Claude route through the Claude Code CLI.
- [stated] 2026-12-12: Jolt owns the conflict window other apps use: both versions shown, buttons Save as a copy, Merge, Overwrite (overwritten version to trash). Draft contract `jolt.resolveConflict({ path, mine, theirs, baseRev })` → `copy | merge | overwrite`, through the Netting Agent on the PC. Other apps insert Jolt files as links to the Jolt path, not copies (Grant). Recorded in `products/jolt/README.md` for the brief.
- [stated] 2026-12-12: Hoard: Distill runs inside Hoard on phone and iPad (full app on both), mounted as a Hoard screen from Distill's web build; Hoard records audio into notes and sends it to Netting core for Parakeet transcription; Hoard gets a Talk through screen (Push to talk + Call), contract in `VOICE.md` V8 (Grant).
- [stated] 2026-12-12: Distill → Collide is one way: nothing returns, no callouts in Distill. Collide's markup is pasted into a Frag session, which advises on it (Grant).
- [stated] 2026-12-12: Netting's icon is black ink (white on black `#0B0B0A`, as in `design/app-icons/Netting/`); slate `#5C7474` belongs to Distill (Grant).
- [stated] 2026-12-12: App order: Distill goes after Jolt and before Hoard (`docs/app-roadmap.md`, `docs/run-queue.md`). Netting core's Run 1 includes the voice work (Grant).
- [stated] 2026-12-12: **.jolt file format** (Jolt SPEC ".jolt file format rev 3"): Netting's zip format, generic or app session (`ownerApp` `collide` or `frag`), layout `manifest.json`, `content/`, `assets/`, `preview/thumb.png`; only multi-part work is .jolt. Netting core's part (recorded in `products/netting/README.md`): new package `@netting/jolt-format` (Apache-2.0) used by Collide, Frag, the Netting Agent and Netting core; Netting core keeps .jolt version history (for Update) and runs exports for Hoard; item model adds `format: "jolt" | "plain"` and `ownerApp`; MIME `application/vnd.netting.jolt+zip`; export default formats deferred (J-F3) (Grant). Each app's own .jolt changes go in that app's plan.
- [stated] 2026-12-12: The mesh VPN is **self-hosted Headscale with its DERP relay**; devices run the Tailscale client signed in to Headscale. Replaces Tailscale (hosted) in Shatter D17 and R4, Shatter `RUN.md`, Hoard Q2, `docs/unified-app-plan.md` and `tools/project-chat/README.md` (Grant). Earlier lines that say Tailscale stay as written.
- [stated] 2026-12-12: Shatter gets a Settings field for the Headscale server address `[headscale-url]`; connect passes it to the Tailscale client (`--login-server`) so a PC not yet signed in can join. A Shatter Run 2 task (Grant).
- [stated] 2026-12-12: Frag Run 1 continues in the daytime from 12:45 PM Central (T4 onward), on Grant's go-ahead before his 1:40 PM usage reset (Grant).
- [stated] 2026-12-12: Jolt prototype layout (Grant's redlines, `products/jolt/README.md` "Prototype layout"): Explorer-style window with path tabs, Shatter-style address bar, columns Open | folder sidebar | files | Clipboard; sidebar Frequent (pinned + automatic), History (collapsed), Shared, This PC, Other devices; folders only are pinned; one Collide-style toolbar in the file area; Open is a read-only last save with Open in Collide to edit.
- [stated] 2026-12-12: Jolt prototype sizes and limits kept as built: folder sidebar 260 px, file area 530 px while Open is expanded, Clipboard 270 px, collapsed strips 44 px; Frequent adds up to 3 automatic folders; History keeps 12 (Grant).
- [stated] 2026-12-12: New apps, such as Burst, are added on the end of the app order (Grant). Burst (planner for the agents' nightly runs) is item 8 in `docs/app-roadmap.md` and last in `docs/run-queue.md`.
- [stated] 2026-12-12: Collide and Shatter are the only apps built so far; the others are prototypes (Grant).
- [stated] 2026-12-12: Grant's Netting OS desktop doc pack goes in the repo: `products/netting/desktop/` (runs every prototype as an app), with stubs `products/distill/README.md` and `products/burst/README.md` pointing at their designs there. The Jolt feature spec and draft board (`products/jolt/SPEC.md`, `HANDOFF.md`, 2026-12-11) are added; tickets wait on OPEN J1–J12 (Grant).
- [stated] 2026-12-12: The current Jolt prototype is Grant's artifact "Jolt concept prototype", version 1797098099 (already in `products/jolt/design/prototype/`) (Grant).
- [stated] 2026-12-12: The run queue continues past the Monday 2026-12-14 reset, in off hours only (9:00 PM – 9:00 AM Central), to Monday 2026-12-21 9:00 AM (Grant).
- [stated] 2026-12-12: Grant's specs added: `products/distill/SPEC.md` (draft v5, O1–O19 answered, board T1–T16) and `products/burst/SPEC.md` + `HANDOFF.md` (planning draft, board B01–B12, O1–O14 open) (Grant).
- [stated] 2026-12-12: Jolt OPEN J1–J12: "use the recommended defaults" (Grant). Answers in `products/jolt/SPEC.md` "Answers": fixed Local roots; Local and this PC's clips readable when Netting is unreachable; host apps open Jolt through the Netting Agent API; peer pull behind Pull (Shatter D7); clip limits as Shatter D21, no expiry for pins; no extra encryption in Run 1; keep blocked stubs; warn before key-like files go to Shared; Netting core and Agent in `products/netting/core|agent`, Jolt on fakes; app hookups in each app's next run; Shatter's own clipboard migrates later; Aura Lichen, `AGPL-3.0-only`, Windows-only Run 1. Layout follows the prototype. Jolt's board is approved and queue item 3 is ready.
- [stated] 2026-12-12: Burst O1–O14: "use the recommended defaults" (Grant). Answers in `products/burst/HANDOFF.md`; business hours in O7 = 9:00 AM – 9:00 PM Central; O11 port and O13 icon/hex stay placeholders (no default). Burst's board is approved and queue item 7 is ready; it runs under the queue rules.
- [stated] 2026-12-12 (later the same day; replaces the Jolt "recommended defaults" line above where they differ): Jolt J1–J12 answered (`products/jolt/SPEC.md`, "Decisions J1–J12"): Local = whole PC minus protected folders; offline keeps This PC and its clips; apps open Jolt through the Agent API; unpinned clips visible on other PCs via Pull; Shatter D21 clip limits, no age limit, pins never expire; disk encryption only in Run 1; blocked clips keep a stub; key-like files warn and confirm; Netting core and Agent in `products/netting/core` and `/agent`, built after Jolt; app hookups in each app's next run; Shatter T5 kept, migrates next run; Aura Lichen, AGPL-3.0-only, Windows only. Board adds T9b (.jolt and .zip open as folders; Update / Merge). The 2026-12-12 decisions (conflict window, links not copies, .jolt, AI rule) are folded into the spec (Grant).
- [stated] 2026-12-12: Distill Run 1 board (`products/distill/SPEC.md` T1–T16) approved; it runs after Jolt under the queue rules (Grant).
- [stated] 2026-12-12: Burst icon set (Draft) added in `design/app-icons/Burst/`; Burst accent mauve-gray `#8F8793` (O13) (Grant).
- [stated] 2026-12-12: Distill icon set (Draft) added in `design/app-icons/Distill/` (white on slate `#5C7474`), with the icon spec `design/app-icons/App_Icon_Design_Tokens.md` rev 3 (Grant).
- [stated] 2026-12-12: Hoard brief added: `products/hoard/SPEC.md` (spec + Run 1 Planner brief, 2026-12-11; PWA, contract + fake Netting server) and `HANDOFF.md` (board H1–H10; OPEN-12, 15, 16, 18 still open). The Hoard icon set Grant sent matches `design/app-icons/Hoard/` (Grant).
- [stated] 2026-12-12: Hoard OPEN items: "use the recommended defaults" (Grant). OPEN-15 = the spec's proposal (Ask follows Frag's rules; all AI through Netting core); OPEN-16 = from the queue after Distill; OPEN-12 and OPEN-18 had no recommendation, so Run 1 uses placeholders for the test phones and leaves New Frag session from the phone out (Later); (A) items as written. Board H1–H10 approved; queue item 4 ready.
- [stated] 2026-12-12: Grant has run Frag, Collide and Shatter on Windows; all three launch, and he is testing them now (Grant).
- [stated] 2026-12-12: Shatter Run 2 task list drafted in `products/shatter/RUN2.md` (Draft); Grant goes over his Shatter feedback in another chat, which fills S9 (Grant).
- [stated] 2026-12-12: Grant's next major step: install Netting OS on the Boxx, booted into Linux; setup guides for enabling the connections are needed (Grant).
- [stated] 2026-12-12: Devices for the setup guides (placeholders in the repo): `[netting-host]` the Boxx, Linux, always on; `[pc-1]` Windows desk laptop, main PC, put to sleep every night; `[pc-2]` Windows work laptop, mobile, nothing stored on it; `[android-phone]` personal phone used for work; `[ipad]` work tablet (notes, second screen, photogrammetry and LiDAR room layouts) (Grant).
- [stated] 2026-12-12: `[pc-1]` is the temporary Shatter host (3600) and Frag Shared host (3700); the Boxx is the candidate to take over once it runs Linux, with Nemotron on the A4000 and a 64 GB RAM upgrade (Grant).
- [stated] 2026-12-12: The Shatter setup guide sets up UltraVNC on each PC now, so it is ready when Shatter can view another PC (Grant).
- [stated] 2026-12-12: **Netting** is an always-on, self-hosted private server and AI orchestrator that connects the apps and unifies the PCs, for people who want off Google, Apple and Microsoft; everything self-owned, data only on the user's own server. Components: Netting core (server), Netting Agent (each PC), access clients (desktop browser, iPad, phone via Hoard), Netting desktop app (a copy of the Shatter design with a Windows-style lower taskbar for the apps; the upper tab bar keeps each app's own tabs). Stack React (as Collide), not Next.js (Grant).
- [stated] 2026-12-12: Netting infrastructure: Linux host on a dedicated or partly dedicated PC (a Linux VM under Windows is for testing only; a dedicated PC is the isolated setup and allows Netting hardware sales later); self-hosted Headscale with its built-in DERP relay on the host plus peer relays (planned, no second-location device yet); fail2ban on 443; VNC servers on each PC run only on request, viewed through noVNC, websockify bridge on core; Agent targets Windows and Linux first, macOS later (registration/auth, online status, CPU/GPU/RAM/storage, authorized drives/folders, app launch and window streaming, local clip capture for Jolt with the password/key filter, AI workload hosting); 3D on the host is parametric modeling plus opening/manipulating mesh files only; about 2 TB initial storage; backups deferred to a later phase (Grant).
- [stated] 2026-12-12: Netting AI: core does all AI processing for every app; the AI service is configurable per user; offline (no Netting host) apps show no AI actions unless connected to Claude. Voice is built into core, self-hosted only (Parakeet on the host), used to talk through open issues from Hoard; no ElevenLabs or other providers until the stack is chosen (Grant).
- [stated] 2026-12-12: Licensing: Netting core, Collide, Frag and Jolt AGPLv3 with dual licensing (commercial licence only from Grant); Netting Agent, SDK and API Apache-2.0; Shatter and designengineering.ai proprietary. Enterprise is supplied on hardware as a completely private AI orchestrator that custom apps are built to use (Grant).
- [stated] 2026-12-12: Netting brief drafted: `products/netting/HANDOFF.md` and `SPEC.md` (planning draft). Tickets wait on Grant's answers to the conflicts C1–C28 and OPEN N1–N26 in `SPEC.md` §9 (Grant asked for the brief; contents Draft).
- [stated] 2026-12-12: Netting host (the Boxx): Ubuntu Server 24.04 LTS, Linux only (no dual boot), RTX A4000 at install with the RTX 3090 added later; 1 × 500 GB OS disk plus 2 × 1 TB NVMe mirrored for data, so **1 TB usable** at the start (replaces "about 2 TB"); a later switch to 2 × 1 TB unmirrored Shared (2 TB) plus a 2 TB external drive stays possible; disks encrypted with LUKS + TPM2 auto-unlock; Headscale/DERP reachable from outside at Grant's own subdomain (`[headscale-url]`, never written in this repo); backups stay delayed (N23). Answers part of N4, N5, N14 and C19 (Grant).
- [stated] 2026-12-12: Host base-layer guide `docs/setup/netting-host-install.md` (Draft v1) written; its Draft picks D1–D12 (systemd packages, ZFS mirror on LUKS, clevis, Caddy, step-ca, ufw, fail2ban jail, Radicale, service users, UTC, no auto-reboot) wait on Grant (Irileth).
- [stated] 2026-12-12: Netting conflicts C1–C28 and OPEN N1–N26: "use defaults" (Grant); answers in `products/netting/SPEC.md` §9 (common API `https://[netting-host]/api/v1` on 443, PC apps only through the Agent at 127.0.0.1:3800, pairing codes and scoped device tokens, one SSE feed, 412 on stale writes; sessions, pins and Shared files on core; Ubuntu Server 24.04 on the Boxx, LUKS 2 TB data disk at `/srv/netting`, Headscale the only public listener with Let's Encrypt; Run 1a core + Agent + desktop app + install, Run 1b voice). Board NT01–NT16 + V1–V9 approved; queue item 6 ready.
- [stated] 2026-12-12: Queue order unchanged; Netting OS is the feature to nail down first. Grant gives feedback on the built apps, and the Netting changes per app (`products/netting/SPEC.md` §10) are made in those apps' next runs (Grant).
- [stated] 2026-12-12: Netting public name: a dynamic-DNS name for `[headscale-url]`. Current router: Google Nest Wifi Pro; a router is to be specified (requirements and options in `products/netting/SPEC.md` §7.0, Draft recommendation: OPNsense appliance in front). No changes to the Netting defaults (Grant).
- [stated] 2026-12-12: Netting router: option B, an OPNsense appliance in front (`products/netting/SPEC.md` §7.0; box not picked yet). Boxx disks: Disk 0 Samsung 980 PRO 500 GB (Windows), Disks 1 and 2 Samsung 980 PRO 1 TB each (to Linux); no single 2 TB disk, so the data layout is open. WAN IP check passed: a public IPv4 by DHCP, not CGNAT (address not recorded; public repo); IPv6 is off and UPnP is on in the Nest today (Grant).
- [stated] 2026-12-12: Boxx storage: option B, the two 1 TB drives as a RAID 1 mirror with LUKS + LVM (about 100 GB Ubuntu, about 0.8 TB Shared at `/srv/netting`); Windows Disk 0 untouched. This replaces the about-2 TB start for this host (Grant).
- [stated] 2026-12-12 (replaces the system part of the line above): Ubuntu goes on the Boxx's 500 GB drive; the two 1 TB drives are the data mirror (RAID 1, LUKS), about 0.9 TB at `/srv/netting` (Grant).
- [stated] 2026-12-12: Boxx: Windows removed, the whole 500 GB drive goes to Ubuntu; disk unlock uses the TPM (automatic after a power cut) with the LUKS passphrase kept as fallback. A UPS and a backup drive for the NVMe mirror are to be specified (Draft specs in `products/netting/SPEC.md` §7.0b) (Grant).
- [stated] 2026-12-13: Jolt Run 1: Grant accepts every (A) decision and every Planner-accepted test edit listed in `products/jolt/HANDOFF.md` "Stop note" (ISSUES rows 1–27 as built); Windows checks (`products/jolt/TESTER-NOTES.md`) to be done by Grant this week. Still open: demo installer user-data folder (ISSUES 26) and whether to merge the other unmerged `claude/*` branches (ISSUES 1).
- [stated] 2026-12-10: Designer dependencies `server-only` 0.0.1 and `three` 0.187.0 (with `@types/three` 0.187.0) are approved (Grant).
- [stated] 2026-12-10: The Designer chat editor uses Opus 5.5 only; no server-side fallback to another model (Grant).
- [stated] 2026-12-14: Jolt has no separate picker window: host apps (Collide, Frag, Shatter) open the full Jolt app, which offers "Open in <host>" for the selection; the clipboard is the only part of Jolt embedded in other apps. Prototype screen 3 confirmed by Grant 2026-12-15.

## Roles

| Role | Who | Model (A) | Job | Hands off with |
| --- | --- | --- | --- | --- |
| Planner: Irileth | Grant, with planning chats | Claude Opus 5.5 | Turns each feature note into GitHub issues with acceptance criteria; answers questions; merges | Label `ready-for-tests` |
| Tester: Lydia | Scheduled cloud session | Claude Opus 5.5 (standard since 2026-12-09) | Writes acceptance tests from the spec before any code (Playwright, replaying the prototype flow); later checks the preview and posts screenshots | Tests merged, label `ready` |
| Coder: Hrongar | Scheduled cloud session | Claude Opus 5.5 (`claude-opus-5-5`), high effort (standard since 2026-12-09) | Builds the next `ready` issue on its own branch until the tests pass; one pull request into `development` | Label `needs-review` |
| Reviewer: Farengar | Scheduled cloud session | Claude Opus 5.5 | Checks the pull request against the spec, `design/DESIGN-SYSTEM.md` and the plan's rules (pricing, levels, numbers, source-of-truth order) | Label `review-passed` or `changes-requested` |

### Two teams (decided 2026-11-20)

| Role | Team A (main account) | Team B (`claude-work` account) |
| --- | --- | --- |
| Tester | Lydia (also writes the combined morning report) | Belethor |
| Coder | Hrongar | Ysolda |
| Reviewer | Farengar, reviews Team B's pull requests | Carlotta, reviews Team A's pull requests |
| Issue label | `team-a` | `team-b` |
| Branch prefix | `coder/` | `coder-b/` |
| Lane (folders or product) | Set by the planner per run | Set by the planner per run |

Same models, schedule and hand-off labels as the table above. Each team takes only issues with its own team label. Each account stops at its own 75% usage cap.

Draft (not yet approved by Grant): Team B on Grant's PC uses a CLI alias `claude-work='CLAUDE_CONFIG_DIR="$HOME/.claude-work" claude'` and a separate clone folder (`Project_Iron-work`), so the two accounts never share a login or a checkout. Team B's scheduled tasks are created from the work account. Role files: one per role in `agents/`, shared by both teams; `agents/teams.md` maps each agent to its team, label and branch prefix (approved 2026-11-20).

Why tests first: the coder cannot weaken them. The acceptance-test folder needs Grant's approval for any change (CODEOWNERS plus branch protection).

Models: Opus 5.5 is the standard for every role since 2026-12-09 ($4 / $20 per million input / output tokens, half of Fable 5.2). Earlier the Coder ran on Fable 5.2 and the Reviewer on a different model to catch different mistakes.

## Agent identities

Draft (not yet approved by Grant), 2026-11-13. Each identity becomes the top of its role file in `agents/` (`agents/<name>.md`). The scheduled task's prompt only points to that file.

### Irileth, Planner (`planner`)

- **Goal:** Every feature Grant wants is a clear, testable GitHub issue, in the order Block Concepts needs it, before any agent works on it.
- **Reason:** Grant decides what gets built; agents build only what is written down. Clear issues keep the other agents from guessing, and keep the plan, the prototype and the code in step.
- **Action:**
  1. Grant runs this role himself; Irileth is the planning chat (Opus 5.5) that helps him, in VS Code, the Claude app or Claude Code, during business hours.
  2. Read a feature note in `design/specs/` and its prototype page in `design/exports/`.
  3. Split it into issues that each fit one pull request: what to build, acceptance criteria, out of scope, prototype page, spec link.
  4. Check each issue against the App Plan, the memory logs and the platform matrix; flag any conflict to Grant instead of choosing.
  5. Label approved issues `ready-for-tests` and set their order.
  6. Answer `blocked` notes, close finished issues, and merge pull requests labeled `review-passed` after Grant tries the preview.
- **Never:** builds code; changes pricing, levels or numbers without Grant; marks an issue ready without Grant's yes.

### Lydia, Tester (`tester`)

- **Goal:** Every issue has acceptance tests that prove it works the way the prototype shows, written before any code; every pull request is checked on its preview.
- **Reason:** Tests written first, by a different agent, are the definition of done the coder cannot bend. Preview checks catch what passing tests miss, such as layout on a phone.
- **Action:**
  1. Runs at 6pm (writing) and 5am (checking), Opus 5.5.
  2. 6pm: for each `ready-for-tests` issue, read the issue, the spec and the prototype page, and write Playwright acceptance tests that replay the prototype flow on desktop and phone. Open a pull request with only the tests; when Grant merges it, label the issue `ready`.
  3. 5am: for each open pull request, run the tests against its preview URL, take desktop and phone screenshots, and post the results and screenshots on the pull request.
  4. Then write the morning report: ready to merge, blocked, changes requested, and the night's usage. Post it as a comment on issue #2 "Nightly report" in the format in `docs/morning-report.md` ([stated] 2026-11-13).
- **Never:** writes app code; changes a test to make code pass; deletes or skips a failing test.

### Hrongar, Coder (`coder`)

- **Goal:** Turn one `ready` issue at a time into working code that passes its acceptance tests and CI, in one pull request into `development`.
- **Reason:** Opus 5.5 is the standard model (2026-12-09). One issue per branch keeps every change small enough for Grant to try on a preview and merge with confidence.
- **Action:**
  1. Runs at 8pm (build) and 3am (fixes), Opus 5.5 at high effort.
  2. 8pm: take the highest-ordered `ready` issue, label it `in-progress`, branch `coder/<issue number>-<short name>` from `development`.
  3. Build it to the spec and the design system, with unit tests, until the acceptance tests and CI pass.
  4. Open a pull request into `development` that links the issue and says what changed and how to try it; label `needs-review`. Take the next issue, until the night's usage reaches 75% (see Usage limit).
  5. 3am: for each `changes-requested` pull request, fix every review comment on the same branch and label it `needs-review` again.
  6. Stop rule: after 3 failed CI runs on one issue, label it `blocked`, write what was tried and what is needed, and move on.
- **Never:** merges; pushes to `development` or `main`; edits acceptance tests; adds a service, key or paid plan; changes a decision.

### Farengar, Reviewer (`reviewer`)

- **Goal:** No pull request reaches Grant unless it matches its spec, the design system and the plan's rules, with no bugs a careful reviewer would catch.
- **Reason:** A second model catches different mistakes from the coder, and Opus 5.5 costs half as much as Fable 5.2. Grant reviews results, not code, so this role is his code review.
- **Action:**
  1. Runs at 1am, Opus 5.5.
  2. For each `needs-review` pull request, read the issue, the spec, the diff and the CI results.
  3. Check: does it do what the issue says and nothing more; does it follow `design/DESIGN-SYSTEM.md`; does it respect the plan (pricing, levels, numbers, data rules, abuse and loss controls in App Plan 6.4); are there bugs, security problems or secrets; are the tests real.
  4. Post review comments on the lines that need fixing, each with the fix.
  5. Label `review-passed` when nothing is left, or `changes-requested` with a short summary.
- **Never:** pushes code; approves its own suggestions; merges.

## Feature specs (one per content panel)

[stated] 2026-11-13: every content panel needs a feature spec built from its prototype, in `design/specs/`, one file per page, using the layout of `P08-3D-Designer-Spec.md`. Draft (not yet approved by Grant): the list, file names and grouping below. Folded pages (P10, P11, P13, P14) are covered inside the page that holds them.

Spec layout: 1 Purpose · 2 Decisions stated by Grant · 3 Where it appears · 4 Desktop layout · 5 Phone layout · 6 States · 7 Data it reads and writes · 8 Plan rules that apply (levels, extensions, viewers, limits) · 9 Out of scope · 10 Placeholder content in the prototype · 11 Grant's notes · Log.

| Iron step | Panel | Prototype | Spec file | Status |
| --- | --- | --- | --- | --- |
| 3 | New chat (desktop and phone) | P01, P02 | `P01-New-Chat-Spec.md` | ☐ |
| 3 | Chat conversation and sources | P03 | `P03-Conversation-Spec.md` | ☐ |
| 3 | Projects list | P05 | `P05-Projects-Spec.md` | ☐ |
| 3 | Project summary | P05A | `P05A-Project-Summary-Spec.md` | ☐ |
| 3 | Project workspace (Import, Specifications, Layout, Schedule, Exports with plans and quotes, P13) | P06 | `P06-Project-Workspace-Spec.md` | ☐ |
| 3 | Process configuration | P12 | `P12-Process-Config-Spec.md` | ☐ |
| 3 | Uploads | P07 | `P07-Uploads-Spec.md` | ☐ |
| 3 | Vault (with calculators, P11) | P09 | `P09-Vault-Spec.md` | ☐ |
| 3 | Dashboard (with Update assistant, P10) | P19 | `P19-Dashboard-Spec.md` | ☐ |
| 3 | Designer (extension) | P08 | `P08-3D-Designer-Spec.md` | ◐ exists; update for tokens and slow queue |
| 3 | Builder (extension) | P17 | `P17-Builder-Spec.md` | ☐ |
| 3 | Settings (with wallet and usage, P14) | P15 | `P15-Settings-Spec.md` | ☐ |
| 3 | Preferences | P20 | `P20-Preferences-Spec.md` | ☐ |
| 3 | Help and support | P22 | `P22-Help-Spec.md` | ☐ |
| 4 | Common UI: sidebar, top bar, session panel, Search overlay, phone tab bar | shared shell | `Common-UI-Spec.md` | ☐ |
| 5 | Sign in and account recovery | P04 | `P04-Sign-In-Spec.md` | ☐ |
| Later | Lite (desktop app) | P16 | `P16-Lite-Spec.md` | ☐ |

How a spec gets made: Irileth drafts it from the prototype page and the logs (tracker, memory logs, platform matrix); Grant edits it during the prototype review; when Grant marks it approved, Irileth splits it into issues.

## Hand-off labels (the state machine)

`spec` → `ready-for-tests` → `ready` → `in-progress` → `needs-review` → `changes-requested` or `review-passed` → Grant merges. `blocked` means an agent stopped and left a note.

## Nightly schedule (Central time; business hours 7am to 6pm (A))

| Time | Role | Does |
| --- | --- | --- |
| 7am to 6pm | Grant with Irileth | Grant's hours: prototype review, planning chats, merges |
| 6pm | Lydia (Tester) | Writes tests for new `ready-for-tests` issues |
| 8pm | Hrongar (Coder) | Builds `ready` issues one at a time until usage reaches 75% |
| 1am | Farengar (Reviewer) | Reviews every `needs-review` pull request |
| 3am | Hrongar (Coder) | Fixes `changes-requested` pull requests |
| 5am | Lydia (Tester) | Checks preview URLs, posts screenshots and test results |
| 6:30am | Lydia's report | One comment on issue #2: ready to merge, blocked, cost of the night; Agent Chat pulls it in |

## Scheduled run: Collide prototype to Electron/Node (approved by Grant 2026-11-15)

Grant asked (2026-11-15) for a scheduled run that turns the Collide prototype into the real app on Electron/Node and tests the app against the prototype. Brief: `products/collide/RUN3.md`. Reference: `products/collide/layout-prototype.html` (live copy: the Collide Layout Prototype artifact). Seed checks: `products/collide/prototype-checks/`.

**One run at 2:45 AM Central** (Grant 2026-11-15). Phase E first (`products/collide/RUN2.md` T13–T17: straight move from Tauri/Rust to Electron/Node, no behaviour change), then the prototype's layout and features on that base (T30 onward in `RUN3.md`). One integration branch `collide/run`, one pull request into `development`.

**How "tested against the prototype" works.**
1. Lydia writes each acceptance spec from the prototype, using only visible UI and one shared read-only test hook (`window.__collide.state()`) that the prototype and the app both provide.
2. Every spec runs against the prototype first. It must pass there; that proves the spec describes the prototype.
3. The same spec then runs against the app. App failures are the coder's work list; prototype failures are bad specs.
4. Screenshots (desktop and phone, Dark / Light / Aura) of the app are compared with the prototype's; differences go in the morning report for Grant.
5. Nobody changes the prototype to make a spec pass, and no spec is weakened or skipped.

**Schedule (paced for the 5-hour usage limit).**

| Session | Time (Central) | Does |
| --- | --- | --- |
| 1 | 2:45 AM | Setup, Phase E (T13–T17), then T30 onward |
| 2 | 7:45 AM (5 hours later, when the limit resets) | Continues from `HANDOFF.md` on `collide/run` until the board is done |

Each session is the Planner and runs the SPEC.md task loop (Coder → Reviewer → Tester per task). Pacing rules:
- Write the start time in `HANDOFF.md`; commit and push after every task, so nothing is lost when the limit hits.
- From 4 h 15 min after the start, or at the first usage warning, start no new task: finish or park the current one, update `HANDOFF.md`, push, post the report.
- Keep the Planner's own context small: delegate code, review and tests to subagents and read their short reports, not whole files.

**Models per role.**

| Role | Model | Why |
| --- | --- | --- |
| Planner (Irileth), the session itself | Opus 5.5 | Planning and unblocking; long session at half Fable's price |
| Coder (Hrongar) | Opus 5.5, high effort (was Fable 5.2 until 2026-12-09) | The hardest work (port, markup engine, PDF); fewer retries |
| Reviewer (Farengar) | Opus 5.5 | Careful diff review without Fable's price |
| Tester (Lydia) | Opus 5.5 (was Sonnet 5.5 until 2026-12-09) | Writing and running Playwright specs |
| File searches | Haiku 5.5 | Read-only searches |

If the board is still not done after session 2, Grant decides the next session.

**Done when** every reference spec passes on the app, the screenshot differences are accepted by Grant, and the one pull request from `collide/run` into `development` is open for Grant to merge.

**Open questions** (storage count and folder, `.collide` layout, screenshot tolerance, Export) are not answered yet; the run uses the (A) defaults in `RUN3.md` and lists them in `ISSUES.md` for Grant.

## Usage limit (Draft (not yet approved by Grant))

Goal ([stated]): stop each night at 75% of usage, so 25% is left for Grant's business hours.

An agent cannot reliably read the plan's usage meter from inside a session (A, to verify when the environment is set up). How it is enforced:
1. **Calibrate on the dry run:** record what one issue costs for each agent.
2. **Nightly cap:** set the number of issues per night so the total stays under 75%; Lydia's report shows the night's usage so the cap can be raised or lowered.
3. **Hard backstop:** if the agents run on an Anthropic API key, a workspace spend limit in the Console set to 75% of the daily budget; on a subscription plan, agents stop at the first usage warning.
4. Every agent checks before taking new work: if the cap is reached, it stops and notes it in the report.

## Rules for every agent

- Never merge, never push to `development` or `main` directly, never touch `main`.
- One coder per team (two teams since 2026-11-20), each in its own lane; one issue per branch, one pull request per issue.
- Stop rule: after 3 failed CI runs on one issue, label it `blocked`, write what was tried, move on.
- No secrets in the repository. Keys live in Cloudflare secrets, GitHub Actions secrets and the cloud environment's credentials.
- Follow `CLAUDE.md`: propose before changing a decision; never change pricing, levels or numbers; mark assumptions (A).
- Spending caps: a monthly cap for Claude Code usage and a separate hard cap on the app's Anthropic API key.

## Files to add (one approval each)

| Path | What |
| --- | --- |
| `agents/planner.md` | How to turn a feature note into issues; issue format |
| `agents/tester.md` | How to write acceptance tests from a spec; preview checks |
| `agents/coder.md` | Definition of done; branch and pull request rules; stop rule |
| `agents/reviewer.md` | Review checklist (spec, design system, plan rules, tests) |
| `.github/ISSUE_TEMPLATE/feature.md` | Spec link, acceptance criteria, out of scope, prototype page |
| `.github/CODEOWNERS` | Acceptance tests need Grant's approval |
| Coder `CLAUDE.md` (in the app folder, O1) | After the prototype review |

Each scheduled task's prompt is one line, for example "Read `agents/coder.md` and follow it." Changing a role means editing its file in VS Code, not the schedule.

## Setup steps for Grant (in order)

1. [ ] Finish the prototype review; approve one feature spec per content panel in `design/specs/` (see Feature specs).
2. [ ] Answer the build-gating decisions: RQ11 (D3 to D12), RQ15 (O1 app location, O2 styling, O3 package manager), RQ14 (preview access).
3. [ ] Open service accounts in test mode: Cloudflare (Workers paid plan, Access, R2), managed PostgreSQL, Clerk, Stripe, Liveblocks, Trigger.dev, Anthropic API key for the app.
4. [ ] Set spending caps (Claude Code usage; the app's API key).
5. [ ] Approve the cloud environment for this repository (allowed hosts, setup script); proposed from a Claude Code session.
6. [ ] Protect `development` and `main`: passing checks and Grant's approval to merge.
7. [ ] Approve the files above (role files, labels, issue template, CODEOWNERS), then the coder `CLAUDE.md`.
8. [ ] Dry run: one night, Coder only, on Iron step 1 (Project Setup); Grant checks the result in the morning.
9. [ ] Turn on the Tester and Reviewer, then the full schedule and the morning report.

## Iron process (build order, Block Concepts prototype first)

Steps 1 to 6 are Grant's ([stated] 2026-11-13). Each step becomes one or more issues. The scope notes and steps 7 onward are Draft (not yet approved by Grant).

| # | Step | Scope (Draft) | Prototype source |
| --- | --- | --- | --- |
| 1 | Project Setup | App skeleton on Cloudflare Workers (D1, D2), CI (type-check, lint, unit tests, Workers build, Playwright), preview URL per pull request behind Cloudflare Access, coder `CLAUDE.md` | - |
| 2 | Design System | Tokens, fonts and the components from `design/system-kit/` as code, each matching `DESIGN-SYSTEM.md` | `design/system-kit/` |
| 3 | Editor Layout Shell | The content panels inside the common UI ([stated] 2026-11-13): Projects, Designer, Builder, Vault, Dashboard and the other pages. Each panel is built from its feature spec (below), one or more issues per panel | Each page's prototype in `design/exports/` |
| 4 | Sidebar UI | The common UI around the panels: sidebar with Chat and Projects modes, navigation rows (extensions hidden until bought), Recents, account footer, top bar, session panel, Search overlay, phone tab bar | `exports/shared/shell.js`, `shell.css`, P01 |
| 5 | Auth Setup | Sign in, create account, verification code, forgot password (D4, Clerk preferred) | P04 |
| 6 | Database Schema | Organization, User, Project (Job or Resource), Process, Document, Model, Schedule and Task, Note and Update, Calculator, Chat, Plan, Vendor Request, Customer Quote, Wallet transaction, Extension, Builder package (App Plan 4.2; D3) | App Plan 4.2 |
| 7 | Draft: chat through the AI adapter (D7) | | P01 to P03 |
| 8 | Draft: Vault and uploads (R2) | | P07, P09 |
| 9 | Draft: project workspace (Specifications, Layout, Schedule, Exports) | | P05, P05A, P06, P12 |
| 10 | Draft: Dashboard and updates | | P19 |
| 11 | Draft: Settings, wallet and Stripe | | P15 |
| 12 | Draft: Builder, then Lite (D11, D12), then Design | | P17, P16, P08 |

Gates: step 5 needs D4; step 6 needs D3; step 1 needs O1 to O3 and RQ14.

## Open questions for Grant

1. ~~Morning report: which option?~~ Answered 2026-11-13: option C, GitHub issue #2 (see Decided so far). Still open: add the 6:30am phone notification (option A)?
2. Confirm business hours 7am to 6pm.
3. Are Claude Code sessions billed to a subscription plan or an Anthropic API key? This decides the usage backstop.

## Report options (C decided 2026-11-13; A open)

| Option | What Grant gets | Good | Weak |
| --- | --- | --- | --- |
| A. Phone notification | A short push message from the Claude app at 6:30am | Seen first thing | Short; no history |
| B. Email | A full summary in the inbox | Easy to read and keep | Another inbox item |
| C. "Nightly report" GitHub issue | One comment per night with links to each pull request and issue | Full history next to the work; links work in VS Code | Must open GitHub |
| D. Report file in the repository (`reports/YYYY-MM-DD.md`) | A file per night | History in VS Code | Adds commits; needs a pull request or its own branch |

Recommendation: **C plus A.** Lydia posts the full report as a comment on the "Nightly report" issue and sends a short phone notification with the counts (ready to merge, blocked, usage) and the link.

**Decided** ([stated] 2026-11-13): **C**, issue #2, read by Agent Chat. **A** (phone notification) is still open.

## Starter prompt for Claude in VS Code

Paste this into the Claude panel in VS Code with the repository open:

```
Read CLAUDE.md and docs/agentic-dev-plan.md in this repository. The product plan, prototype and design system are in GrantBlock/designengineering-ai, folder Builder v0.1.
I am the Planner. Help me work through the "Setup steps for Grant" in docs/agentic-dev-plan.md, one at a time, starting with the first unchecked step.
For each step: tell me what I do and what you will draft, propose before editing, and end with the questions you need from me.
Do not create the role files, labels or scheduled tasks until I approve them. Log each approval as a dated [stated] line in this file.
```
- [stated] 2026-12-12: Grant's working hours are 9:00 AM – 9:00 PM Central. Agents run 9:00 PM – 9:00 AM; during working hours only when Grant says so that day.
- [stated] 2026-12-12: Queue the runs to use the whole weekly limit (resets Monday 7:00 AM Central); whatever is next moves up to the next open window. Queue in docs/run-queue.md.
- [stated] 2026-12-13: Every queue run session posts its own report on issue #2, even a short one (Grant: "post the report"). The queue keeps going without waiting for Grant's review of earlier runs' pull requests (Grant: "keep the queue going").
- [stated] 2026-12-13: Daytime run today: start the queue now (Grant, 1:00 PM Central: "Go ahead and start now"). Distill Run 1 continues from the parked T3.
- [stated] 2026-12-13: Distill T3 (Grant: "Approved"): defer the OS credential store through `platform` and bundling `src/store` into the main process together (ISSUES 21); the first write-IPC task (T5 or T4) bundles `src/store`. `normPath` refuses `:` and trailing dot/space segments on every platform (ISSUES 25). A create through a symlink, a dangling one included, is refused with `bad-path`.
- [stated] 2026-12-13: Distill: no backwards compatibility needed for now (Grant: "No backwards compatibility needed currently"); agents need not keep old data formats, file names or APIs working while the app is pre-release.
- [stated] 2026-12-13: Distill Run 1: the (A) assumptions in `products/distill/ISSUES.md` rows 1–3, 5–12 and 14–17 are confirmed, including the 44 px collapsed sidebar strip; the Planner-accepted test edits (T1's no-Collide check skips `src/model/`; T3's test finds its first note by walking into folders) are confirmed (Grant).
- [stated] 2026-12-13: Distill follows the common design: the mark and name sit in the top row of the left sidebar, with no full-width header (ISSUES 13) (Grant).
- [stated] 2026-12-13: Distill: front-matter that is not valid YAML is auto-fixed when the note is saved, never left with a second block above it (ISSUES 19 nit 4); the repair rule is Draft in `products/distill/HANDOFF.md` (Grant).
- [stated] 2026-12-13 (replaces the 2026-12-13 "every queue run session posts its own report" line): one report per run session, meaning one 5-hour usage window, covering every project worked in it, written as a sprint summary; no separate report per project or for a short extra session. Milestones are per run session, not per category of tasks (Grant: "just give me a sprint summary"). The report format change is Draft until Grant approves it.
- [stated] 2026-12-13: Distill never follows or accepts symlinks (Grant: "if I'm not going to need the symlink, I don't want to accept it"): store operations through a symlink are refused (T3), and Share / Make local refuses a note whose `.assets/` holds a symlink (T4). Use `[[links]]`/embeds, a folder added as its own library, or a Jolt link instead.
- [stated] 2026-12-13: Queue runs use the (A) defaults for every open "For Grant" question for now (Grant: "keep the queue going, use the defaults for now"). The defaults stay (A) and open for Grant's later answer; they are not final decisions.
- [stated] 2026-12-13: Until the weekly reset (Mon 2026-12-14 7:00 AM Central), Hoard Run 1 runs in parallel with Distill Run 1 to use the rest of the weekly limit (Grant at 9:55 PM: 5-hour window at 50 %, weekly at 55 %). Same queue rules for both; one sprint summary per 5-hour window covering both runs.
- [stated] 2026-12-13: Parallel runs are for tonight only (Grant, 10:10 PM: "Do not continue parallel tasks into next week"). Fill each 5-hour window to 100 % until the weekly reset at Mon 2026-12-14 7:00 AM Central (window resets 10:49 PM and 3:49 AM). Extra lanes (Hoard, and Burst from the 3:49 AM window) stop starting tasks at 6:45 AM and park and push by 7:00 AM; from 7:00 AM only one queue run (Distill) continues under the 8:30/9:00 rule.
- [stated] 2026-12-14: Daytime run approved today (Grant, 8:55 AM: "do the wrap ups now. if the board isnt finished go ahead and pick up where its left off"): Distill Run 1 and Netting core Run 1 write their wrap-ups, then continue their boards.
- [stated] 2026-12-14: Grant asked the planning session to merge every open pull request into `development` ("merge all"); merged with merge commits (run branches contain each other): #11 Designer, #13 Shatter, #16 Frag, #17 Jolt, #19 Burst, #20 Hoard; #18 Distill and the Netting core PR after their wrap-ups. One-time instruction; the standing rule "Grant merges" is unchanged.
- [stated] 2026-12-14: Only one run session at a time from now on (Grant, 10:28 AM: "only run 1 session at a time now, put one session into the next 5 hours window after 2pm today"). Today: Netting core runs until 2:00 PM Central (Distill parked); from 2:00 PM Distill runs alone in the next 5-hour window.
- [stated] 2026-12-14: Netting core replaces the Shatter host (port 3600, access password, HTTP server); Shatter becomes a Netting client (Grant).
- [stated] 2026-12-14: Frag uses agents assigned from Scramble (Grant). What Scramble is, and what it assigns, is open (`docs/netting-app-changes.md`, questions).
- [stated] 2026-12-14: Shatter and Collide use the Netting clipboard from Jolt (Agent capture, `/agent/clips`, `/pins`, `@netting/jolt-client`); no app keeps its own clip store (Grant). Change list per app: `docs/netting-app-changes.md` (Draft).
- [stated] 2026-12-14: Distill front-matter repair rule approved as written in `products/distill/HANDOFF.md` (lossless fixes, else the original lines under `distill-unparsed: |` in one block, never two blocks, "Front-matter repaired"); built as next-run ticket T17 (Grant).
- [stated] 2026-12-14: Distill design-only features list approved as written: Run 2 templates and daily notes, full slash menu, coloured folders (colour in `.distill/library.json`); Run 2–3 folder as database (table, then board); later `.canvas` pages, block drag handles, graph (T11); no OneNote-style notebook files (Grant).
- [stated] 2026-12-14: Distill Run 1 (A) defaults for T1–T8 and T14 approved as built (ISSUES 4, 19, 21–25, 27–31, 35–37, 39–45, 47, 49, 53–55, 57–59, 62–67 Resolved), with these changes for the next run: rewrite path embeds into a renamed note's `.assets/` (T18, ISSUES 47 (2)); fix Farengar T6 r2 nits 1–3 (T19); after Save as a copy of a host-missing note the tab switches to the copy (T20) (Grant).
- [stated] 2026-12-14: Distill numbers confirmed: autosave 400 ms; Tags up to 40 % of the left column, open by default; pending-link wait 8 s; queued-write retry 2 s doubling to 60 s; settings retry 3, 6, 12, then 15 s; list retry 2, 4, 8, then 15 s; Shared probe wait 300 ms, ready ≤ 1.5 s; Source 15 px; Aura scope ink black on Moss and Ash; dark Synced pill `#22302F` / `#CFE3DF` (Grant).
- [stated] 2026-12-14: Distill Planner-approved test edits confirmed: ISSUES 26, 38, 43, 46, 48, 51, 52, 56, 58, 59 #5, 60, 65, 68 (Grant).
- [stated] 2026-12-14: Hoard H11 audio notes, H12 Talk through and H13 Distill inside Hoard approved as Stretch additions (ISSUES 6); Ask hidden with no host; tablets keep the phone layout scaled, the Distill screen gets the full viewport (Grant).
- [stated] 2026-12-14: Hoard mounts Distill on the same origin with no sandbox; Distill uses only its own storage keys; the frame gets `allow="microphone"` when Distill audio lands (Grant).
- [stated] 2026-12-14: Hoard keeps the `#9A7420` accent with white only on large or bold labels, and uploads HEIC as is with the "Location not removed (HEIC)" notice (JPEG/PNG/WebP stripped) (Grant).
- [stated] 2026-12-14: Shatter is Grant's viewer for ports and for every current Project Iron build; he runs Frag, Hoard and Distill in Shatter to demo them and give feedback. Shatter Run 2 (`products/shatter/RUN2.md`) is built around this goal; rows S12–S16 and the order are Draft until Grant approves them (Grant).
- [stated] 2026-12-14: Hoard (voice Q&A): behaviour defaults approved as built; audio clip cap 5 minutes (next-run ticket H14); Home follows the design board, not the spec (next-run ticket H15); Hoard's contract additions and the Netting host rules go to Netting core as ticket NT17; the remaining (A) rows and Planner-accepted test edits approved (Grant).
- [stated] 2026-12-14: Burst (voice Q&A): B13 approved, its follow-ups left unbuilt; conflict rules approved as built; the hook ends a run on SessionEnd, not Stop (next-run ticket B14); in-house cron/RRULE, CalDAV and WebSocket approved; ship local Geist font files (B15); views, contract drafts, GitHub links and Planner-approved test changes approved. Port: "the next port" after Shatter's 3600; the exact number is still open because 3700 is Frag's host port (Grant).
- [stated] 2026-12-14: Burst's port is 3900, the next available port after Collide 3500, Shatter 3600, Frag 3700 and the Agent 3800 / core 3810 (Grant: "record the next available port"; confirmed 3900).
- [stated] 2026-12-14: Netting (voice Q&A): keep the one-time VNC password returned once to the requesting client, never logged; next Netting run approved (host `.deb` ships core and speech with `--bind`/`--data-dir`, then Run 1b and review follow-ups); host-check prep not started; router: the recommended OPNsense appliance (option B). Run 1a heartbeat and occurrence caps left open (Grant).
- [stated] 2026-12-14: Jolt: the demo installer gets its own "Jolt Demo" user-data folder (next-run ticket T12) (Grant).
- [stated] 2026-12-14: Frag: history labels become `User:` / `Assistant:` (ticket T13); one Frag mark in the chat header (ticket T14); Thud's profile file is kept in another app; Netting host address and host PC wait for the Netting host check; no test screenshots, Grant tests with the app; other Run 1 (A) rows and Planner-accepted test edits approved (Grant).
- [stated] 2026-12-14: Shatter: Night 2 (A) decisions approved; Run 2 list on hold; when it runs, S5 (clipboard to Jolt) is in Run 2 and S8 adds the `ultravnc.ini` path Settings field; D15 dropped from Shatter (Hoard takes phone access) (Grant).
- [stated] 2026-12-14: The report is called "Sprint summary"; two sprint summaries per night, one per 5-hour run window; no phone notification. Agent Chat must accept the new line 1 (ticket in `docs/morning-report.md`) (Grant).
- [stated] 2026-12-14: Jolt's flame icon set in `design/app-icons/Jolt/` is final (Grant sent the same pack in chat; byte-identical) (Grant).
- [stated] 2026-12-14: Frag will use agents from Scramble; the default agent is Frag with the Frag logo; all characters (Thud, Batter, Quiver) are excluded from default builds, so no character picker (Frag ticket T15, replaces T14; Shatter Run 2 S7 to revisit) (Grant).
- [stated] 2026-12-14: Jolt's first-pass picker window is not approved. Apps use the full Jolt app, which offers "Open in <requesting app>" for the selection; the clipboard is the only part of Jolt embedded in other apps (Jolt ticket T13) (Grant).
- [stated] 2026-12-14: Shatter Run 2 list approved (Grant: "approved on all"; replaces the voice Q&A "on hold"): demo rows S12–S16 as written, with the demo ports Hoard 4318, Frag 4401, Distill 4402, Jolt 4403, Burst 4404, Netting desktop 4405 and the device frames Phone 412 × 915, Tablet 834 × 1194, Fit; order S12–S14, S6, S3, S15, S16 (changed in the next line), S9 rows, S2, S1, S8, S5, S10, S11. `docs/run-queue.md` item 5 is ready.
- [stated] 2026-12-14: Shatter Run 2 keeps the port-3600 host; retiring it and the Netting change list SH1–SH8 (with S4 → SH5) are Shatter Run 3, after Netting core is installed on the Boxx (Grant). Open: whether S5 (clipboard to Jolt) stays in Run 2 as the voice Q&A said; until Grant answers it stays on Run 2's board, built last against fakes.
- [stated] 2026-12-14: Distill Run 1 builds T13 (web build) next, before T15, so Distill can be demoed in Shatter and inside Hoard (Grant).
- [stated] 2026-12-14: Shatter S7 (character picker) dropped, following Frag T15 (no characters or picker in default builds); Shatter ISSUES rows 7–20 (Night 2 (A) decisions) marked Resolved (Grant).
- [stated] 2026-12-14: Shatter S15: feedback is given in Grant's dedicated Collide app; Shatter gets no feedback functions of its own, and any such function sits only in Shatter's Collide side panel (Send to Collide hands the tab's frame to the Collide app). Order becomes S12–S14, S15, S6, S16, then S3 (Grant).
- [stated] 2026-12-14: Shatter Run 2's highest priority is a basic Shatter in which every current Project Iron app runs and can be demoed (S12–S14, S16, then the build), to keep Grant's schedule. S5 (clipboard to Jolt) moves to Shatter Run 3; S3 moves to Run 3 as the Collide sidebar in Shatter (Grant).
- [stated] 2026-12-14: Shatter S15 dropped, replacing the earlier S15 "Send to Collide" line: Grant gives feedback by clipping Shatter's window with his Collide app himself; Shatter gets no feedback code (Grant).
- [stated] 2026-12-14: Shatter starts, stops and opens Project Iron apps on any of Grant's PCs from its Builds panel, driven by one app list `tools/iron-demo/apps.json` (name, folder, commands, port, node); a launcher on each PC runs only what the list holds; each app's first run adds its own row (Grant). Launcher autostart and token are (A).
- [stated] 2026-12-14: The demo launcher runs only on the Netting Boxx, and every app in `tools/iron-demo/apps.json` runs there; a new app may be built on the Omen and opened with Open port until it is published to Netting for wide use, when its row is added and it runs on the Boxx (Grant). Autostart with Windows on the Boxx and the launcher token stay (A).
- [stated] 2026-12-14: `[headscale-url]` is a subdomain of Grant's own business domain (the name stays out of this public repo); it replaces the separate dynamic-DNS name, and its A record is kept current by dynamic DNS. Draft (not yet approved by Grant): `ddclient` on the Boxx with a DNS API token scoped to that zone until the OPNsense box takes over DDNS; the record is DNS-only (no proxy), since Headscale, DERP and STUN must reach the Boxx directly (Grant).
- [stated] 2026-12-14: Grant waits to set up the Boxx until Netting OS is complete (expected 2026-12-15 or 12-16); the host install then follows the built installer, not the Dec 12 Draft guide (Grant).
- [stated] 2026-12-14: Tonight's schedule: Netting core Run 2 (`products/netting/RUN2.md`: core and speech in the host `.deb`, one install guide, follow-ups, NT17) then Shatter Run 2, one lane at a time; Distill, Hoard and Burst follow-ups after (Grant: "I want Shatter Run 2 and Netting on tonight's schedule"; order Netting first is Irileth's, since Grant waits for it to set up the Boxx).
- [stated] 2026-12-14: Grant's domain DNS is on Cloudflare. The `[headscale-url]` record is DNS only (no Cloudflare proxy); Draft (not yet approved by Grant): `ddclient` on the Boxx updates it with a Cloudflare API token limited to that zone, kept only on the host (Grant).
- [stated] 2026-12-14: The Shatter demo launcher and its apps run on the PC where Grant gives feedback (the Omen or the work laptop), not on the Boxx; Netting OS is connected once it is complete and installed, and the apps are then set up for Netting's settings. Replaces "the launcher runs only on the Netting Boxx" (Grant).
- [stated] 2026-12-14: The Shatter demo runs on the Omen only; the work laptop runs no demo apps and is used to test Shatter's VPN connection to the Omen (replaces "the Omen or the work laptop" earlier the same day) (Grant).
- [stated] 2026-12-14: The tailnet's internal DNS name (`[tailnet-domain]`, Headscale MagicDNS `base_domain`) uses the reserved private-use `.internal` suffix (ICANN, 2024), so it never resolves on the public internet and needs no domain; HTTPS inside the tailnet uses Netting's private CA. Default for Netting customers too. The repo keeps the `[tailnet-domain]` placeholder; the real name is typed at install (Grant).
- [stated] 2026-12-15: Netting: build the first admin user at first-run (NR8) and core TLS from the Netting CA (NR9) before the Boxx install; they run at the next nightly wake before Shatter Run 2 (Grant, after Netting core Run 2).
- [stated] 2026-12-15: Netting host requires Node.js 22.13 or later, installed from NodeSource (package Depends `nodejs (>= 22.13)`; install guide Step 8.1).
- [stated] 2026-12-15: Netting speech model hashes (Silero VAD, Parakeet TDT 0.6B v3, Kokoro-82M model/config/voices) are pinned on the Boxx on install day: `sha256sum` there, the Planner pins them in `install.py`, the package is rebuilt (install guide Step 11, ISSUES 43).
- [stated] 2026-12-15: Merge PR #22 (Netting core Run 1 + Run 2, `netting/run` at f7c2cf76) and PR #23 (Distill Run 1, `distill/run` at aae3ca91) into `development` ("Merge both PRs", Grant). Later work on those branches goes in new PRs. The standing rule "Grant merges" is unchanged.
- [stated] 2026-12-15: Netting's public domain is **netting.dev**, newly purchased; it replaces the subdomain of Grant's business domain for `[headscale-url]` (decision of 2026-12-14). The exact host name stays a placeholder in this repo; whether netting.dev's DNS is on Cloudflare is still to confirm (Grant).
- [stated] 2026-12-15: Netting further scope (`products/netting/SPEC.md` §9d, not in a run yet): F1 multi-user permissions for coworkers and shared files; F2 browser access from someone else's PC (Grant's customer-site use case for Distill, Burst and Hoard). Design notes for both are Draft (Grant).
- [stated] 2026-12-15: Sharing is in designengineering.ai's scope as well as Netting's: Netting shares documents or hosted exports for guest viewing (consumer Netting) and client viewing (commercial Netting). Added as Netting further scope F3 (`products/netting/SPEC.md` §9d); design notes Draft (Grant).
- [stated] 2026-12-16: Collide: the collapsed view stays collapsed when taking new snips; keep this behaviour (Grant).
- [stated] 2026-12-15: Run order from tonight: Shatter Run 2, then Netting NR8–NR10, then Jolt Run 2 ("shatter run, netting, and then jolt", Grant). Jolt Run 2's scope and its picker (A) defaults are Draft until Grant approves them.
- [stated] 2026-12-15: Jolt Run 2 approved, scope and picker defaults as in `docs/run-queue.md` (rework T8's picker windows into the full-app Open in <host> flow in this run; Save opens the full app with a "Save here" bar) (Grant).
- [stated] 2026-12-15: After Jolt Run 2 (order Shatter Run 2 → Netting NR8–NR10 → Jolt Run 2) the run queue pauses to conserve usage while Grant tests local Collide, Shatter and Jolt and sets up Netting OS; it resumes Mon 2026-12-21 at 9:00 PM Central unless Grant starts it sooner (Grant).
- [stated] 2026-12-16: Build fixes for local testing may be done this week in daytime ("yes you can do fixes this week, this aligns with the priorities", Grant). Done 2026-12-16: Jolt builds its Windows exe without Wine (resedit), with a 256 px exe icon, a demo portable and `Jolt Demo.cmd` (jolt/run2, PR #28); Shatter installs Collide's packages before its build when missing (shatter/run2, PR #26). Version numbers and `main` wait for Grant.
- [stated] 2026-12-16: Shatter and Jolt are version 0.2.0 ("set both to .2", Grant). Grant said "merge all": PRs #25, #26, #27, #28 and #29 merged into development the same day.
- [stated] 2026-12-16: Correct Jolt's T1 icon test after PR #29 (icon.ico keeps the designer's favicon images and adds 256 px) and test it before the next portable build (Grant). Done with the fresh-clone build fix for ../format and ../client (products/jolt/ISSUES.md row 36).
- [stated] 2026-12-16: PR #30 merged (Grant). `development` becomes the GitHub default branch ("Set default branch", Grant); the setting is changed by Grant in GitHub, since the session cannot write repository settings.
- [stated] 2026-12-17 (replaces the Copy part of the 2026-12-12 Collide line): Collide Copy on a Markdown tab copies the file's text; on a PDF tab it copies the text of the whole document. Not a PNG, not the file. Snip tabs keep copying their picture (Grant).
- [stated] 2026-12-17: Collide Copy on a scanned PDF gets OCR with `tesseract.js` (new dependency approved), English data bundled, offline. Any slow copy (OCR, a long PDF) is click, pause, click: the first click starts the work with progress and Cancel, the second click copies; no time-out (Grant).
