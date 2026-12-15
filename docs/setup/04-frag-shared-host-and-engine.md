# 4. Frag: Shared host and its engine

Draft (not yet approved by Grant). 2026-12-12. Frag 0.1.0 (Run 1).

## What it is for

Two separate connections:

1. **The engine**: where Frag's answers come from. The rule for every app (Grant 2026-12-12): all AI goes through **Netting core**. With no Netting host reachable, Frag uses **Claude directly** if this PC is signed in to the Claude Code CLI. Otherwise its AI actions are hidden.
2. **The Shared host** on port **3700** (D15): it holds Shared threads, so a thread shared on one PC shows on the others. Local threads never leave the PC.

| PC | Frag role |
| --- | --- |
| `[pc-1]` desk laptop | **Frag host**, temporary (Grant 2026-12-12). Sleeps every night, so Shared threads queue as "waiting for host" until it wakes |
| `[pc-2]` work laptop | **Connected PC** |
| `[netting-host]` | Later: Netting core is the engine, running the local model on the Boxx's GPU (Grant's plan) |

## Works today / waits

| Part | Status |
| --- | --- |
| Engine: **Claude (this PC)** through the Claude Code CLI, on each PC | **Works today** |
| Frag host mode on `[pc-1]`, with an access password | **Works today, for `[pc-1]` only.** In 0.1.0 the host binds **127.0.0.1** (the tailnet address is wired to nothing yet, ISSUES 11), so no other PC can reach 3700 |
| `[pc-2]` as a Connected PC syncing Shared threads | **Waits for a Frag fix** (binding the tailnet address). A live two-PC chat also waits for Frag Run 2 (ISSUES 14, item 18) |
| Engine: **Netting core** | **Waits for Netting core.** Also, Frag 0.1.0's stub calls `GET /v1/health` over plain HTTP at the **Netting host** setting. Core's contract is `https://[netting-host]/api/v1` with the private CA (SPEC 3.1, C1, C4), so Frag's route has to be updated when core lands |
| Frag inside Collide | **Works today** if your Collide build has the Frag button. Its thread is in memory only (ISSUES 15) |
| Frag inside Shatter's right sidebar | Only in a Shatter build from the Frag run (T8b). Shatter 0.1.0 from Shatter Run 1 has no Frag (D33) (A: check your build) |

## Prerequisites

- Guide 1 on both PCs. The interim ACL rule includes `tag:pc:3700` (ready for the fix).
- Frag 0.1.0 installed (it is).
- For the engine: **Claude Code** installed and signed in on each PC that asks.

## Steps

### A. Engine, on each PC

1. Install Claude Code if it isn't installed, then sign in once in a terminal: `claude`, and follow the sign-in.
2. Check: `claude auth status` reports a login (A: Frag uses this check).
3. In Frag: **Settings → Engine → Check again**. The status bar should read **Engine: Claude (this PC)**.
4. If it reads "CLI missing" and Claude Code came from npm (only `claude.cmd` on the PATH): set **Claude Code path** to the full path of `claude.exe`, or of `claude.cmd`. A path containing `" % & | < > ^` is refused (ISSUES 4).
5. Leave **Netting host** empty until Netting core runs. Empty means "not reachable", so Frag goes straight to Claude.

### B. Frag host: `[pc-1]`

1. **Firewall**, ready for the fix. Create it before Frag first starts its host. In an admin PowerShell:
   ```
   New-NetFirewallRule -DisplayName "Frag host 3700 (tailnet)" -Direction Inbound -Protocol TCP -LocalPort 3700 -RemoteAddress 100.64.0.0/10 -Action Allow -Profile Any
   ```
2. **Settings → Host**: mode **Frag host**. **Host port** `3700`. **Access password**: a long one, kept in your password manager, with its own **Set password** button. Frag keeps only a salted hash. Without a password the host doesn't start.
3. **Save**.

### C. Connected PC: `[pc-2]` (waits for the fix; set up when it lands)

1. **Settings → Host**: mode **Connected PC**. **Host address** `[pc-1-ip]`, port `3700`. **Use the IP address:** Frag answers 421 to a host name (ISSUES 13).
2. **Access password**: the host's. It's stored encrypted with Windows (safeStorage).
3. **Save**.

## Check

- Each PC: the status bar reads **Engine: Claude (this PC)**. A question about a Take shot answers within about 10 s, with Seen / Assumed.
- Turn the engine off as a test: sign out (`claude auth logout`, (A)) and press **Check again**. The message box hides Ask and says why.
- `[pc-1]`: `netstat -ano | findstr :3700` shows `127.0.0.1:3700 LISTENING` in 0.1.0. **After the fix** it should show `[pc-1-ip]:3700`, never `0.0.0.0:3700`.
- After the fix: a thread shared on `[pc-2]` shows on `[pc-1]`. With `[pc-1]` asleep, `[pc-2]` shows "waiting for host" and syncs when it wakes.

## Undo

- **Engine:** clear **Claude Code path**; `claude auth logout` (A) signs the CLI out.
- **Host / Connected:** Settings → Host, back to the default mode. Shared threads stay on `[pc-1]` in Frag's user-data folder (`Frag\Shared\`) until you delete them.
- **Firewall:** `Remove-NetFirewallRule -DisplayName "Frag host 3700 (tailnet)"`.
