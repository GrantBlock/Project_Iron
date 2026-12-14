// SPDX-License-Identifier: AGPL-3.0-only
// NT15 / SPEC 6 "Never syncs": one todo per item, each naming the task that fills it. Fill the body, never delete the line.
import { describe, it } from "vitest";

describe("NT15 never-sync list (SPEC 6)", () => {
  it.todo("1 Settings in every app: no core route accepts or returns app settings; sessions/Shared reject a settings path (NT06 Shared store, NT13 app)");
  it.todo("2 Device keys, app tokens, Headscale pre-auth keys, CA key, AI service keys, VNC passwords: absent from every GET body, SSE event, export and dataDir plaintext (NT03 done-part tested in identity/tokens; NT09 AI keys, NT11 VNC, NT14 CA)");
  it.todo("3 Masked or blocked clip content and unpinned clip content never reach core; a Pull is one-off on request (NT07 Clips, NT10 clip filter)");
  it.todo("4 Local items stay local unless the user shares them: an Agent sync run uploads no item without share=true (NT06 Shared store, NT10 Agent)");
  it.todo("5 Picture data in a Frag \"Text only\" share is not uploaded (NT08 Session store, Frag D18)");
  it.todo("6 Protected folders (~/.ssh, %APPDATA%\\Microsoft\\Credentials, the Agent's data folder) and anything outside authorized roots are refused for browse, sync and Pull (NT04 relayed browsing, NT10 Agent roots)");
  it.todo("7 Per-PC caches, queues and indexes are not in any sync set or export (NT10 Agent, NT06 export stub)");
  it.todo("8 Prompt and response bodies never in AI logs (capture logger during a fake AI call; assert zero body text) and audio never leaves the host (NT09 AI router, V-run voice)");
});
