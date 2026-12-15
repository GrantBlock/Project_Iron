import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
    // Replaces the global fetch with one that fails: no test reaches the network.
    setupFiles: ["./test/no-network.ts"],
  },
});
