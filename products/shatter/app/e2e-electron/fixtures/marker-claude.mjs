#!/usr/bin/env node
// S6 e2e (Lydia): a fake `claude` that leaves a trace before it behaves as Frag's own fake (products/frag/app/e2e-electron/fixtures/fake-claude.mjs).
// Every start appends one line (its arguments) to the file named by FAKE_CLAUDE_MARKER; a test that expects "claude was never started" checks that
// the file does not exist or is empty. FAKE_CLAUDE_SIGNED_OUT=1 makes `auth status` fail, as in the original. No real `claude` is ever run.
/* global process */
import { appendFileSync } from "node:fs";

const marker = process.env.FAKE_CLAUDE_MARKER;
if (marker) appendFileSync(marker, `${process.argv.slice(2).join(" ")}\n`);
await import("../../../../frag/app/e2e-electron/fixtures/fake-claude.mjs");
