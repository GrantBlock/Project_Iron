import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  define: { __FRAG_VERSION__: JSON.stringify("0.0.0-test") },
  server: { fs: { allow: ["../../.."] } },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}", "../../../packages/scope/**/*.test.ts"],
    css: false,
  },
});
