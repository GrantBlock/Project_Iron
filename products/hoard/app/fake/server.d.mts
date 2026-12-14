// Types for the fake Netting server module (plain JS), for the TypeScript tests that mount it in-process.
import type { RequestListener } from "node:http";

export const FAKE_TOKEN: string;
export const FAKE_PAIRING_CODE: string;
export function createFake(opts?: { distDir?: string }): { ctx: { state: unknown }; handler: RequestListener };
