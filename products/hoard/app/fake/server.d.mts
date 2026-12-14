// Types for the fake Netting server module (plain JS), for the TypeScript tests that mount it in-process.
import type { IncomingMessage, RequestListener } from "node:http";
import type { Duplex } from "node:stream";

export const FAKE_TOKEN: string;
export const FAKE_PAIRING_CODE: string;
export function createFake(opts?: { distDir?: string }): {
  ctx: { state: unknown };
  handler: RequestListener;
  upgrade: (req: IncomingMessage, socket: Duplex, head: Buffer) => void;
};
