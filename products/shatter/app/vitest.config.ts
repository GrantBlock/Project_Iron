import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  define: { __SHATTER_VERSION__: JSON.stringify("0.0.0-test") },
  // T8b (Lydia, test harness): packages/frag (repo root, no node_modules of its own) imports react and the testing library: resolve them from this app (one copy), as Collide's vitest.config.ts does.
  resolve: { dedupe: ["react", "react-dom", "@testing-library/react"] },
  server: { fs: { allow: ["../../.."] } },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
    css: false,
  },
});
