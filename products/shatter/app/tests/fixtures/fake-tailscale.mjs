#!/usr/bin/env node
/* global process, console, setTimeout */
// T3 test fixture (Lydia): a fake `tailscale` CLI for unit and Electron e2e tests. No network, no login, no real data.
//
// Driven by a JSON state file whose path is in env SHATTER_FAKE_TAILSCALE_STATE:
//   {
//     "backend": "Running" | "Stopped" | "Starting" | "NeedsLogin",
//     "self":  { "name": "pc-1", "address": "100.64.0.1", "os": "linux" },
//     "peers": [ { "name": "pc-2", "address": "100.64.0.2", "online": true, "os": "windows" }, ... ],
//     "upDelayMs":   optional number: `up` writes "Starting", waits this long, then writes "Running" (default 0),
//     "statusFails": optional boolean: `status` exits 1 with a message on stderr and no JSON (a broken daemon)
//   }
//
// Commands (the ones Shatter uses):
//   status --json   prints a `tailscale status --json`-shaped object (BackendState, Self, Peer keyed by node key,
//                   TailscaleIPs, HostName, DNSName, Online, OS); exit 0. Peer is null unless backend is "Running".
//   up              backend → "Running" (via "Starting" when upDelayMs > 0); exit 0. Any extra argument → exit 2, except
//                   S1: exactly `--login-server <url>` (two items, url non-empty) is accepted.
// S1: when env SHATTER_FAKE_TAILSCALE_LOG is set, every call appends its argv as one JSON array per line to that file
// (before anything else, so refused calls are recorded too).
//   down            backend → "Stopped"; exit 0.
// Anything else, or no state file → exit 2 with a message on stderr.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";

const file = process.env.SHATTER_FAKE_TAILSCALE_STATE;
if (process.env.SHATTER_FAKE_TAILSCALE_LOG) appendFileSync(process.env.SHATTER_FAKE_TAILSCALE_LOG, `${JSON.stringify(process.argv.slice(2))}\n`);
const fail = (msg, code = 2) => {
  process.stderr.write(`fake-tailscale: ${msg}\n`);
  process.exit(code);
};
if (!file) fail("SHATTER_FAKE_TAILSCALE_STATE is not set");

let state;
try {
  state = JSON.parse(readFileSync(file, "utf8"));
} catch (e) {
  fail(`cannot read state file ${file}: ${e.message}`);
}
const save = () => writeFileSync(file, JSON.stringify(state, null, 2));

const key = (i) => `nodekey:${String(i).padStart(64, "0")}`;
const node = (n, i, online) => ({
  ID: `n-${i}`,
  PublicKey: key(i),
  HostName: n.name,
  DNSName: `${n.name}.example-tailnet.ts.net.`,
  OS: n.os ?? "windows",
  UserID: 1,
  TailscaleIPs: n.address ? [n.address] : [],
  Online: online,
  ExitNode: false,
  Active: online,
});

function status() {
  if (state.statusFails) fail("failed to connect to local tailscaled (fake)", 1);
  const running = state.backend === "Running";
  const peers = state.peers ?? [];
  const out = {
    Version: "fake",
    BackendState: state.backend,
    TailscaleIPs: running && state.self?.address ? [state.self.address] : null,
    Self: state.self ? node(state.self, 1, running) : null,
    Peer: running ? Object.fromEntries(peers.map((p, i) => [key(i + 2), node(p, i + 2, !!p.online)])) : null,
    Health: [],
  };
  console.log(JSON.stringify(out, null, 2));
}

const [cmd, ...rest] = process.argv.slice(2);
if (cmd === "status" && rest.length === 1 && rest[0] === "--json") {
  status();
} else if (cmd === "up" && (rest.length === 0 || (rest.length === 2 && rest[0] === "--login-server" && rest[1]))) {
  const delay = Number(state.upDelayMs ?? 0);
  if (delay > 0) {
    state.backend = "Starting";
    save();
    await new Promise((r) => setTimeout(r, delay));
    state = JSON.parse(readFileSync(file, "utf8"));
  }
  state.backend = "Running";
  save();
} else if (cmd === "down" && rest.length === 0) {
  state.backend = "Stopped";
  save();
} else {
  fail(`unsupported command: ${[cmd, ...rest].join(" ")}`);
}
