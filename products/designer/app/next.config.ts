import path from "node:path";
import type { NextConfig } from "next";

// The workspace root (products/designer) holds the lockfile and the @iron/designer package.
const workspaceRoot = path.resolve(import.meta.dirname, "..");

const nextConfig: NextConfig = {
  // The package ships TypeScript source; Next compiles it.
  transpilePackages: ["@iron/designer"],
  turbopack: { root: workspaceRoot },
  outputFileTracingRoot: workspaceRoot,
  // `next dev` would otherwise write an AGENTS.md into this folder; app/CLAUDE.md covers it.
  agentRules: false,
};

export default nextConfig;
